import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { AgentGraphError, createAgentGraph, createAgentSession } from "../src/ai/index.js";
import type { AgentNodeResult, AgentSession, AgentUI } from "../src/ai/index.js";

function mockStream(target: string[], tty = false): NodeJS.WritableStream {
  return {
    isTTY: tty,
    write(chunk: string | Uint8Array): boolean {
      target.push(String(chunk));
      return true;
    },
  } as NodeJS.WriteStream;
}

function text(chunks: string[]): string {
  return stripAnsi(chunks.join(""));
}

function watching(session: AgentSession): { session: AgentSession; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    session: {
      agent(name: string, own?: Parameters<AgentSession["agent"]>[1]): AgentUI {
        calls.push(name);
        return session.agent(name, own);
      },
    },
  };
}

describe("agent graph", () => {
  afterEach(() => {
    setColorEnabled(true);
  });

  it("paints the handoff under the source block and returns the last output", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const watched = watching(createAgentSession({ theme: "default", stream: mockStream(chunks, true) }));
    const graph = createAgentGraph(watched.session);
    const input = "Describe the retry helper";

    graph.add({
      name: "Documentation Agent",
      run(value, agent): Promise<AgentNodeResult> {
        agent.start(value);
        agent.complete();
        return Promise.resolve({ output: value, handoff: { to: "Test Agent", input: value, reason: "docs ready" } });
      },
    });
    graph.add({
      name: "Test Agent",
      run(value, agent): Promise<AgentNodeResult> {
        agent.start(value);
        agent.complete();
        return Promise.resolve(value);
      },
    });
    expect(chunks).toEqual([]);
    expect(watched.calls).toEqual([]);

    graph.edge("Documentation Agent", "Test Agent");
    const output = await graph.run("Documentation Agent", input);

    expect(output).toBe(input);
    expect(watched.calls[0]).toBe("Documentation Agent");
    expect(watched.calls).toContain("Test Agent");
    expect(text([chunks.at(-1) ?? ""])).toBe(
      [
        "✦ SCRIPTDX AI",
        "Agent: Documentation Agent",
        "Tools: 0",
        "",
        "✓ Describe the retry helper",
        "→ Test Agent",
        "  docs ready",
        "",
        "✦ SCRIPTDX AI",
        "Agent: Test Agent",
        "Tools: 0",
        "",
        "✓ Describe the retry helper",
        "",
      ].join("\n"),
    );

    const docs = watched.session.agent("Documentation Agent");
    const tests = watched.session.agent("Test Agent");
    const passage = { kind: "handoff", label: "Documentation Agent → Test Agent", detail: "docs ready" };
    expect(docs.timeline()).toEqual(expect.arrayContaining([expect.objectContaining(passage)]));
    expect(tests.timeline()).toEqual(expect.arrayContaining([expect.objectContaining(passage)]));
  });

  it("colors only the handoff arrow", async () => {
    setColorEnabled(true);
    const chunks: string[] = [];
    const graph = createAgentGraph(createAgentSession({ stream: mockStream(chunks, true) }));
    graph.add({
      name: "Documentation Agent",
      run(_value, agent): Promise<AgentNodeResult> {
        agent.start("Describe the retry helper");
        agent.complete();
        return Promise.resolve({ output: "done", handoff: { to: "Test Agent", input: "next", reason: "docs ready" } });
      },
    });
    graph.add({
      name: "Test Agent",
      run(value): Promise<AgentNodeResult> {
        return Promise.resolve(value);
      },
    });
    graph.edge("Documentation Agent", "Test Agent");
    await graph.run("Documentation Agent", "Describe the retry helper");
    const lines = (chunks.at(-1) ?? "").split("\n");
    expect(lines).toContain("\x1b[1;36m→\x1b[0m Test Agent");
    expect(lines).toContain("  docs ready");
  });

  it("refuses a missing edge or a missing node without running the destination", async () => {
    const chunks: string[] = [];
    const graph = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream(chunks) }));
    const ran: string[] = [];
    graph.add({
      name: "Documentation Agent",
      run(_value, agent): Promise<AgentNodeResult> {
        ran.push("Documentation Agent");
        agent.start("Reading");
        agent.complete();
        return Promise.resolve({ output: "docs", handoff: { to: "Test Agent", input: "go" } });
      },
    });
    graph.add({
      name: "Test Agent",
      run(): Promise<AgentNodeResult> {
        ran.push("Test Agent");
        return Promise.resolve("nope");
      },
    });

    const missingEdge = await graph.run("Documentation Agent", "go").catch((error: unknown) => error);
    expect(missingEdge).toBeInstanceOf(AgentGraphError);
    expect(ran).toEqual(["Documentation Agent"]);
    expect(text(chunks)).not.toContain("→");

    const orphan = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream([]) }));
    const orphanRan: string[] = [];
    orphan.add({
      name: "Documentation Agent",
      run(): Promise<AgentNodeResult> {
        orphanRan.push("Documentation Agent");
        return Promise.resolve({ output: "docs", handoff: { to: "Missing", input: "go" } });
      },
    });
    orphan.edge("Documentation Agent", "Missing");
    const missingNode = await orphan.run("Documentation Agent", "go").catch((error: unknown) => error);
    expect(missingNode).toBeInstanceOf(AgentGraphError);
    expect(orphanRan).toEqual(["Documentation Agent"]);
  });

  it("stops when the next handoff would pass the ceiling", async () => {
    const graph = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream([]) }), { maxHandoffs: 0 });
    const ran: string[] = [];
    graph.add({
      name: "Documentation Agent",
      run(): Promise<AgentNodeResult> {
        ran.push("Documentation Agent");
        return Promise.resolve({ output: "docs", handoff: { to: "Test Agent", input: "go", reason: "docs ready" } });
      },
    });
    graph.add({
      name: "Test Agent",
      run(): Promise<AgentNodeResult> {
        ran.push("Test Agent");
        return Promise.resolve("tests");
      },
    });
    graph.edge("Documentation Agent", "Test Agent");
    const error = await graph.run("Documentation Agent", "go").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentGraphError);
    expect(ran).toEqual(["Documentation Agent"]);

    const finished = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream([]) }), {
      maxHandoffs: 0,
    });
    finished.add({
      name: "Documentation Agent",
      run(): Promise<AgentNodeResult> {
        return Promise.resolve("stays");
      },
    });
    await expect(finished.run("Documentation Agent", "go")).resolves.toBe("stays");
  });

  it("allows a cycle until the handoff ceiling", async () => {
    let runs = 0;
    const graph = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream([]) }));
    graph.add({
      name: "Documentation Agent",
      run(): Promise<AgentNodeResult> {
        runs += 1;
        return Promise.resolve({ output: "loop", handoff: { to: "Documentation Agent", input: "again" } });
      },
    });
    graph.edge("Documentation Agent", "Documentation Agent");
    const error = await graph.run("Documentation Agent", "start").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentGraphError);
    expect(runs).toBe(9);
  });

  it("rejects an unknown entry before any node runs", async () => {
    const graph = createAgentGraph(createAgentSession({ theme: "minimal", stream: mockStream([]) }));
    let ran = false;
    graph.add({
      name: "Documentation Agent",
      run(): Promise<AgentNodeResult> {
        ran = true;
        return Promise.resolve("docs");
      },
    });
    const error = await graph.run("Missing", "go").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentGraphError);
    expect(ran).toBe(false);
  });
});
