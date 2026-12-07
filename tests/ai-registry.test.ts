import { afterEach, describe, expect, it } from "vitest";
import {
  AgentProviderError,
  createProvider,
  listProviders,
  openAiCompatibleStream,
  registerProvider,
} from "../src/ai/index.js";
import type { AgentModelChunk, AgentProviderAdapter, AgentProviderContext } from "../src/ai/provider-types.js";

const builtins = ["openai", "anthropic", "gemini", "ollama"] as const;

type Call = { url: string; init: RequestInit };

function requestUrl(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null && "url" in input && typeof input.url === "string") {
    return input.url;
  }
  return "";
}

function recordingFetch(body: string): { calls: Call[]; fetch: typeof fetch } {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    calls.push({ url: requestUrl(input), init: init ?? {} });
    return Promise.resolve(new Response(body, { status: 200 }));
  };
  return { calls, fetch: fetchImpl };
}

function once(chunk: AgentModelChunk): AsyncIterable<AgentModelChunk> {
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

function echoAdapter(label: string, seen: { current?: AgentProviderContext }): AgentProviderAdapter {
  return {
    name: "echo",
    defaultBaseUrl: "http://127.0.0.1:9",
    requiresKey: false,
    stream(_request, context) {
      seen.current = context;
      return once({ kind: "text", text: label });
    },
  };
}

describe("provider registry", () => {
  const previousGroqKey = process.env.GROQ_API_KEY;

  afterEach(() => {
    if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousGroqKey;
    registerProvider({
      name: "openai",
      defaultBaseUrl: "https://api.openai.com/v1",
      requiresKey: true,
      stream: openAiCompatibleStream,
    });
  });

  it("registers a custom name and keeps the built-ins in front", async () => {
    expect(listProviders()).toEqual([...builtins]);
    process.env.GROQ_API_KEY = "from-env";
    registerProvider({
      name: "groq",
      defaultBaseUrl: "https://api.groq.com/openai/v1",
      requiresKey: true,
      stream: openAiCompatibleStream,
    });

    let called = false;
    const blocked: typeof fetch = () => {
      called = true;
      return Promise.resolve(new Response(""));
    };
    expect(() => createProvider({ provider: "groq", model: "llama", fetch: blocked })).toThrow(AgentProviderError);
    expect(() => createProvider({ provider: "missing", model: "llama", apiKey: "k", fetch: blocked })).toThrow(
      /Unknown provider "missing"/,
    );
    expect(called).toBe(false);
    expect(listProviders()).toEqual([...builtins, "groq"]);

    const recorded = recordingFetch('data: {"choices":[{"delta":{"content":"pong"}}]}\n\n');
    const result = await createProvider({
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      apiKey: "groq-key",
      fetch: recorded.fetch,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(result.text).toBe("pong");
    expect(recorded.calls[0]?.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(recorded.calls[0]?.init.headers).toMatchObject({ authorization: "Bearer groq-key" });

    const seen: { current?: AgentProviderContext } = {};
    const signal = new AbortController().signal;
    registerProvider(echoAdapter("first", seen));
    registerProvider(echoAdapter("second", seen));
    const echo = await createProvider({
      provider: "echo",
      model: "local",
      fetch: blocked,
    }).complete({ messages: [{ role: "user", content: "hi" }], signal });
    expect(echo).toEqual({ text: "second", toolCalls: [] });
    expect(seen.current?.baseUrl).toBe("http://127.0.0.1:9");
    expect(seen.current?.signal).toBe(signal);
    expect(seen.current?.fetch).toBe(blocked);
    expect(called).toBe(false);
    expect(listProviders()).toEqual([...builtins, "groq", "echo"]);
  });

  it("drops a replaced built-in from the list and restores it with the original parser", async () => {
    registerProvider({
      name: "openai",
      defaultBaseUrl: "https://proxy.example/v1",
      requiresKey: true,
      stream(_request, context) {
        return once({ kind: "text", text: context.baseUrl });
      },
    });
    expect(listProviders().includes("openai")).toBe(false);
    expect(listProviders().filter((name) => (builtins as readonly string[]).includes(name))).toEqual([
      "anthropic",
      "gemini",
      "ollama",
    ]);

    let called = false;
    const blocked: typeof fetch = () => {
      called = true;
      return Promise.resolve(new Response(""));
    };
    const replaced = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret",
      fetch: blocked,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(replaced.text).toBe("https://proxy.example/v1");
    expect(called).toBe(false);

    registerProvider({
      name: "openai",
      defaultBaseUrl: "https://api.openai.com/v1",
      requiresKey: true,
      stream: openAiCompatibleStream,
    });
    expect(listProviders().slice(0, 4)).toEqual([...builtins]);

    const recorded = recordingFetch("data: [DONE]\n\n");
    await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret",
      fetch: recorded.fetch,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(recorded.calls[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
  });
});
