import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { createAgentSession, createAgentUI } from "../src/ai/index.js";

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

afterEach(() => {
  setColorEnabled(true);
});

describe("model reasoning", () => {
  it("records the thought and leaves the live line to progress", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });

    agent.reason("The README has no architecture section.");
    agent.progress("Generating documentation");

    expect(text(chunks)).toBe(
      ["· The README has no architecture section.", "⟳ Generating documentation", ""].join("\n"),
    );
    const thought = agent.timeline().find((event) => event.kind === "reasoning");
    expect(thought?.label).toBe("reasoning");
    expect(thought?.detail).toBe("The README has no architecture section.");
    expect(agent.timeline().some((event) => event.kind === "stream")).toBe(false);
  });

  it("ignores an empty string and accumulates the next thoughts", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });

    agent.reason("");
    agent.reason("First pass.");
    agent.reason("Second pass.");

    expect(text(chunks)).toBe(["· First pass.", "· Second pass.", ""].join("\n"));
    const thoughts = agent.timeline().filter((event) => event.kind === "reasoning");
    expect(thoughts.map((event) => event.detail)).toEqual(["First pass.", "Second pass."]);
  });

  it("keeps the live line when a thought arrives during it", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });

    agent.start("Analyzing repository");
    agent.reason("The README has no architecture section.");
    agent.write("final answer");

    expect(text([chunks.at(-1) ?? ""])).toBe(
      ["⟳ Analyzing repository", "· The README has no architecture section.", "final answer", ""].join("\n"),
    );
    expect(agent.timeline().map((event) => event.kind)).toEqual(["start", "reasoning"]);
  });

  it("prefixes the thought when several agents share a non-TTY stream", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const session = createAgentSession({
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const docs = session.agent("Documentation Agent");
    session.agent("Test Agent");
    docs.reason("The README has no architecture section.");

    expect(text(chunks)).toBe("Documentation Agent · The README has no architecture section.\n");
  });
});
