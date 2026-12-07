import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { createAgentUI, evaluate } from "../src/ai/index.js";
import type { AgentModelChunk, AgentProvider, AgentSchema } from "../src/ai/index.js";

const search: AgentSchema = {
  name: "Search",
  fields: [
    { name: "files", type: "string", required: true },
    { name: "query", type: "string", required: true },
    { name: "limit", type: "number" },
  ],
};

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

function oneChunk(chunk: AgentModelChunk): AsyncIterable<AgentModelChunk> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<AgentModelChunk> {
      let done = false;
      return {
        next(): Promise<IteratorResult<AgentModelChunk>> {
          if (done) return Promise.resolve({ value: undefined, done: true });
          done = true;
          return Promise.resolve({ value: chunk, done: false });
        },
      };
    },
  };
}

describe("evaluate", () => {
  it("scores inclusion, exclusion, json fields, and the token ceiling", () => {
    const answer = "The retry helper backs off.";
    expect(
      evaluate(answer, [
        { kind: "includes", text: "retry" },
        { name: "no secrets", kind: "excludes", text: "token" },
        { kind: "maxTokens", limit: 4000, usage: { input: 1200, output: 840 } },
      ]),
    ).toEqual([
      { name: "includes", kind: "includes", value: 1 },
      { name: "no secrets", kind: "excludes", value: 1 },
      { name: "maxTokens", kind: "maxTokens", value: 1 },
    ]);

    expect(evaluate(answer, [{ kind: "includes", text: "Retry" }])).toEqual([
      { name: "includes", kind: "includes", value: 0, detail: "Retry" },
    ]);
    expect(evaluate(answer, [{ kind: "excludes", text: "retry" }])).toEqual([
      { name: "excludes", kind: "excludes", value: 0, detail: "retry" },
    ]);
    expect(evaluate("{}", [{ kind: "json", schema: { name: "Empty", fields: [] } }])).toEqual([
      { name: "json", kind: "json", value: 1 },
    ]);
    expect(evaluate('{"files":"README.md"}', [{ kind: "json", schema: search }])).toEqual([
      { name: "json", kind: "json", value: 0.5, detail: "query" },
    ]);
    expect(evaluate('{"files":"a"}', [{ kind: "json", schema: search }])[0]?.detail).toBe("query");
    expect(
      evaluate("{}", [
        {
          kind: "json",
          schema: {
            name: "Search",
            fields: [
              { name: "query", type: "string", required: true },
              { name: "files", type: "string", required: true },
            ],
          },
        },
      ]),
    ).toEqual([{ name: "json", kind: "json", value: 0, detail: "query, files" }]);
    expect(evaluate("not-json", [{ kind: "json", schema: search }])).toEqual([
      { name: "json", kind: "json", value: 0, detail: "invalid json" },
    ]);
    expect(evaluate("[]", [{ kind: "json", schema: search }])[0]?.detail).toBe("invalid json");
    expect(evaluate("null", [{ kind: "json", schema: search }])[0]?.detail).toBe("invalid json");
    expect(evaluate(answer, [{ kind: "maxTokens", limit: 1000, usage: { input: 800, output: 700 } }])).toEqual([
      { name: "maxTokens", kind: "maxTokens", value: 1000 / 1500, detail: "1500/1000" },
    ]);
    expect(evaluate(answer, [{ kind: "maxTokens", limit: 2040, usage: { input: 1200, output: 840 } }])).toEqual([
      { name: "maxTokens", kind: "maxTokens", value: 1 },
    ]);
  });
});

describe("agent.score", () => {
  afterEach(() => {
    setColorEnabled(true);
  });

  it("prints each score and records the value on the timeline", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const answer = "The retry helper backs off.";
    const scores = evaluate(answer, [
      { kind: "includes", text: "retry" },
      { kind: "maxTokens", limit: 4000, usage: { input: 1200, output: 840 } },
      { kind: "json", schema: search },
    ]);
    for (const item of scores) agent.score(item);

    expect(text(chunks)).toBe(
      ["Score: includes 1.00", "Score: maxTokens 1.00", "Score: json 0.00", "  invalid json", ""].join("\n"),
    );
    expect(agent.timeline().map((event) => ({ kind: event.kind, label: event.label, detail: event.detail }))).toEqual([
      { kind: "score", label: "includes", detail: "1.00" },
      { kind: "score", label: "maxTokens", detail: "1.00" },
      { kind: "score", label: "json", detail: "0.00 invalid json" },
    ]);
  });

  it("paints a missing required field under the score", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks),
    });
    for (const item of evaluate('{"files":"README.md"}', [{ kind: "json", schema: search }])) agent.score(item);
    expect(text(chunks)).toBe(["Score: json 0.50", "  query", ""].join("\n"));
  });

  it("keeps an open live line and stacks scores under it", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });
    agent.start("Analyzing repository");
    agent.score({ name: "includes", kind: "includes", value: 1 });
    agent.score({ name: "excludes", kind: "excludes", value: 0, detail: "retry" });
    expect(text([chunks.at(-1) ?? ""])).toBe(
      ["⟳ Analyzing repository", "Score: includes 1.00", "Score: excludes 0.00", "  retry", ""].join("\n"),
    );
    expect(agent.timeline().map((event) => event.kind)).toEqual(["start", "score", "score"]);
  });

  it("does not score a provider run", async () => {
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const provider: AgentProvider = {
      name: "ollama",
      model: "llama3.1",
      stream(): AsyncIterable<AgentModelChunk> {
        return oneChunk({ kind: "text", text: "The retry helper backs off." });
      },
      complete(): Promise<never> {
        return Promise.reject(new Error("run must not call provider.complete"));
      },
    };
    await agent.run(provider, { messages: [{ role: "user", content: "hi" }] });
    expect(agent.timeline().some((event) => event.kind === "score")).toBe(false);
  });
});
