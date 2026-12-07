import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { AgentProviderError, createAgentUI, createProvider } from "../src/ai/index.js";
import type { AgentModelChunk, AgentProvider } from "../src/ai/provider-types.js";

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

function asyncChunks(chunks: readonly AgentModelChunk[]): AsyncIterable<AgentModelChunk> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<AgentModelChunk> {
      let index = 0;
      return {
        next(): Promise<IteratorResult<AgentModelChunk>> {
          const value = chunks[index];
          index += 1;
          if (value === undefined) return Promise.resolve({ value: undefined, done: true });
          return Promise.resolve({ value, done: false });
        },
      };
    },
  };
}

function providerOf(chunks: AgentModelChunk[], model = "claude-sonnet"): AgentProvider & { completed: boolean } {
  const provider = {
    name: "anthropic",
    model,
    completed: false,
    stream(): AsyncIterable<AgentModelChunk> {
      return asyncChunks(chunks);
    },
    complete(): Promise<never> {
      provider.completed = true;
      return Promise.reject(new Error("run must not call provider.complete"));
    },
  };
  return provider;
}

describe("agent.run", () => {
  afterEach(() => {
    setColorEnabled(true);
  });

  it("paints reasoning under the live line and closes with usage", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });
    const provider = providerOf([
      { kind: "reasoning", text: "The README has no architecture section." },
      { kind: "text", text: "Summarize target: " },
      { kind: "text", text: "retry helper" },
      { kind: "usage", tokens: { input: 3, output: 4 } },
    ]);

    const result = await agent.run(provider, { messages: [{ role: "user", content: "Summarize the README" }] });

    expect(provider.completed).toBe(false);
    expect(result).toEqual({
      text: "Summarize target: retry helper",
      reasoning: "The README has no architecture section.",
      toolCalls: [],
      tokens: { input: 3, output: 4 },
    });
    expect(text([chunks.at(-1) ?? ""])).toBe(
      [
        "✓ Running claude-sonnet",
        "· The README has no architecture section.",
        "Summarize target: retry helper",
        "Tokens: 7",
        "  input: 3",
        "  output: 4",
        "",
      ].join("\n"),
    );
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(true);
  });

  it("buffers text on a non-TTY stream and still prints each thought", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    await agent.run(
      providerOf([
        { kind: "reasoning", text: "The README has no architecture section." },
        { kind: "text", text: "Summarize target: " },
        { kind: "text", text: "retry helper" },
      ]),
      { messages: [{ role: "user", content: "Summarize the README" }] },
    );

    expect(text(chunks)).toBe(
      [
        "⟳ Running claude-sonnet",
        "· The README has no architecture section.",
        "Summarize target: retry helper",
        "",
      ].join("\n"),
    );
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(false);
  });

  it("keeps a live line the host already opened", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });
    agent.start("Analyzing repository");
    await agent.run(providerOf([{ kind: "text", text: "retry helper" }]), {
      messages: [{ role: "user", content: "Summarize the README" }],
    });
    expect(text([chunks.at(-1) ?? ""])).toBe(["⟳ Analyzing repository", "retry helper", ""].join("\n"));
    expect(agent.timeline().filter((event) => event.kind === "start").map((event) => event.label)).toEqual([
      "Analyzing repository",
    ]);
  });

  it("paints a tool name without terminal escapes and keeps the colored banner", async () => {
    setColorEnabled(true);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks, true),
    });
    const name = "\u001b[2Aforjado\u001b]0;x\u0007";
    const body = `data: ${JSON.stringify({
      choices: [{ delta: { tool_calls: [{ index: 0, function: { name, arguments: "{}" } }] } }],
    })}\n\ndata: [DONE]\n\n`;
    const provider = createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    });
    const result = await agent.run(provider, { messages: [{ role: "user", content: "hi" }] });
    const frame = chunks.at(-1) ?? "";
    const lines = frame.split("\n");
    expect(lines[0]).toBe("\u001b[1;36m✦\u001b[0m SCRIPTDX AI");
    expect(frame).toContain("Calling tool: forjado");
    expect(frame).not.toContain("\u001b[2A");
    expect(frame).not.toContain("\u001b]0;");
    expect(result.toolCalls).toEqual([{ name, args: {} }]);
    expect(agent.timeline().find((event) => event.kind === "tool")?.label).toBe(name);
  });

  it("paints a tool call as running and does not run it", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const result = await agent.run(
      providerOf([{ kind: "tool_call", name: "file_search", args: { query: "auth" } }]),
      { messages: [{ role: "user", content: "find auth" }] },
    );
    expect(result.toolCalls).toEqual([{ name: "file_search", args: { query: "auth" } }]);
    expect(text(chunks)).toContain("⟳ Calling tool: file_search\n");
    expect(text(chunks)).toContain("  query: auth\n");
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(false);
  });

  it("leaves painted text in place when the provider fails", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });
    const provider = providerOf([]);
    provider.stream = (): AsyncIterable<AgentModelChunk> => ({
      [Symbol.asyncIterator](): AsyncIterator<AgentModelChunk> {
        let failed = false;
        return {
          next(): Promise<IteratorResult<AgentModelChunk>> {
            if (!failed) {
              failed = true;
              return Promise.resolve({ value: { kind: "text", text: "partial" }, done: false });
            }
            return Promise.reject(new AgentProviderError("Provider request failed (401).", 401));
          },
        };
      },
    });
    const error = await agent
      .run(provider, { messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof AgentProviderError ? error.status : undefined).toBe(401);
    expect(text([chunks.at(-1) ?? ""])).toContain("partial");
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(false);
  });

  it("rejects an aborted request without closing the block", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const provider = createProvider({
      provider: "ollama",
      model: "llama3.1",
      fetch: () => Promise.reject(new Error("should not be called")),
    });
    const error = await agent
      .run(provider, { messages: [{ role: "user", content: "hi" }], signal: AbortSignal.abort() })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof Error ? error.message : "").toBe("aborted");
    expect(error instanceof AgentProviderError ? error.status : 0).toBeUndefined();
    expect(text(chunks)).toContain("⟳ Running llama3.1\n");
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(false);
  });

  it("paints a provider chunk without terminal escapes and keeps the colored banner", async () => {
    setColorEnabled(true);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks, true),
    });
    const content = "\u001b[2Aforjado\u001b]0;x\u0007";
    const body = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
    const provider = createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    });
    await agent.run(provider, { messages: [{ role: "user", content: "hi" }] });
    const frame = chunks.at(-1) ?? "";
    const lines = frame.split("\n");
    expect(lines[0]).toBe("\u001b[1;36m✦\u001b[0m SCRIPTDX AI");
    expect(frame).toContain("forjado");
    expect(frame).not.toContain("\u001b[2A");
    expect(frame).not.toContain("\u001b]0;");
  });

  it("does not complete the block when the provider body exceeds 5242880 bytes", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    const piece = new Uint8Array(1024 * 1024);
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls <= 5) controller.enqueue(piece);
        else controller.enqueue(new TextEncoder().encode("LEAKED-BODY"));
      },
    });
    const provider = createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    });
    const error = await agent
      .run(provider, { messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof Error ? error.message : "").toBe("Provider response exceeds 5242880 bytes.");
    expect(error instanceof Error ? error.message : "").not.toContain("LEAKED-BODY");
    expect(text(chunks)).not.toContain("LEAKED-BODY");
    expect(agent.timeline().some((event) => event.kind === "complete")).toBe(false);
  });

  it("waits for the whole stream before painting text when stream is false", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, true),
    });
    await agent.run(
      providerOf([
        { kind: "text", text: "Hello " },
        { kind: "text", text: "world" },
      ]),
      { messages: [{ role: "user", content: "hi" }] },
      { stream: false },
    );
    const frames = chunks.map((chunk) => stripAnsi(chunk));
    expect(frames.some((frame) => frame.includes("Hello ") && !frame.includes("world"))).toBe(false);
    expect(text([chunks.at(-1) ?? ""])).toContain("Hello world");
  });
});
