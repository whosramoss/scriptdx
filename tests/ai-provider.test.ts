import { afterEach, describe, expect, it } from "vitest";
import { AgentProviderError, createProvider } from "../src/ai/index.js";

type Call = { url: string; init: RequestInit };

function requestUrl(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null && "url" in input && typeof input.url === "string") {
    return input.url;
  }
  return "";
}

function recordingFetch(body: string, status = 200): { calls: Call[]; fetch: typeof fetch } {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    calls.push({ url: requestUrl(input), init: init ?? {} });
    return Promise.resolve(new Response(body, { status }));
  };
  return { calls, fetch: fetchImpl };
}

function sse(events: string[]): string {
  return events.map((event) => `data: ${event}`).join("\n\n") + "\n\n";
}

function bodyOf(call: Call | undefined): Record<string, unknown> {
  const body = call?.init.body;
  if (typeof body !== "string") return {};
  const parsed: unknown = JSON.parse(body);
  return isRecord(parsed) ? parsed : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function headersOf(call: Call | undefined): Record<string, string> {
  return call?.init.headers as Record<string, string>;
}

describe("provider adapters", () => {
  const previousKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  it("rejects a missing cloud key and an unknown name before fetch", () => {
    process.env.OPENAI_API_KEY = "from-env";
    let called = false;
    const fetchImpl: typeof fetch = () => {
      called = true;
      return Promise.resolve(new Response(""));
    };
    expect(() => createProvider({ provider: "openai", model: "gpt-4o", fetch: fetchImpl })).toThrow(
      AgentProviderError,
    );
    expect(() =>
      createProvider({ provider: "anthropic", model: "claude-sonnet", apiKey: "   ", fetch: fetchImpl }),
    ).toThrow(AgentProviderError);
    expect(() => createProvider({ provider: "gemini", model: "gemini-2.0-flash", fetch: fetchImpl })).toThrow(
      AgentProviderError,
    );
    expect(() => createProvider({ provider: "groq", model: "x", apiKey: "secret", fetch: fetchImpl })).toThrow(
      /Unknown provider "groq"/,
    );
    expect(called).toBe(false);
  });

  it("joins an OpenAI stream into text, a tool call, and tokens", async () => {
    const recorded = recordingFetch(
      sse([
        JSON.stringify({ choices: [{ delta: { content: "Hello " } }] }),
        JSON.stringify({ choices: [{ delta: { content: "world" } }] }),
        JSON.stringify({
          choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "file_search", arguments: "" } }] } }],
        }),
        JSON.stringify({
          choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"query":"auth"}' } }] } }],
        }),
        JSON.stringify({ usage: { prompt_tokens: 1200, completion_tokens: 840 } }),
        "[DONE]",
      ]),
    );
    const provider = createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      baseUrl: "https://example.com/v1/",
      fetch: recorded.fetch,
    });
    const result = await provider.complete({
      messages: [{ role: "user", content: "Summarize the README" }],
      tools: [{ name: "file_search", description: "search", parameters: { type: "object" } }],
    });
    const call = recorded.calls[0];
    expect(call?.url).toBe("https://example.com/v1/chat/completions");
    expect(headersOf(call).authorization).toBe("Bearer secret-key");
    expect(bodyOf(call).stream).toBe(true);
    expect(bodyOf(call).stream_options).toEqual({ include_usage: true });
    expect(result).toEqual({
      text: "Hello world",
      toolCalls: [{ name: "file_search", args: { query: "auth" } }],
      tokens: { input: 1200, output: 840 },
    });
  });

  it("keeps an invalid tool-argument string", async () => {
    const recorded = recordingFetch(
      sse([
        JSON.stringify({
          choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "file_search", arguments: "not-json" } }] } }],
        }),
      ]),
    );
    const result = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: recorded.fetch,
    }).complete({ messages: [{ role: "user", content: "go" }] });
    expect(result.toolCalls).toEqual([{ name: "file_search", args: "not-json" }]);
    expect(recorded.calls[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("joins Anthropic text, thinking, and tool arguments", async () => {
    const blocks: Array<[string, unknown]> = [
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hmm" } }],
      ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hi" } }],
      ["content_block_start", { type: "content_block_start", index: 2, content_block: { type: "tool_use", name: "file_search" } }],
      ["content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"query":' } }],
      ["content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"auth"}' } }],
      ["message_start", { type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 0 } } }],
      ["message_delta", { type: "message_delta", usage: { output_tokens: 4 } }],
    ];
    const raw = blocks.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}`).join("\n\n");
    const recorded = recordingFetch(raw);
    const result = await createProvider({
      provider: "anthropic",
      model: "claude-sonnet",
      apiKey: "secret-key",
      fetch: recorded.fetch,
    }).complete({
      messages: [
        { role: "system", content: "Be brief" },
        { role: "user", content: "Summarize the README" },
      ],
    });
    expect(headersOf(recorded.calls[0])["x-api-key"]).toBe("secret-key");
    expect(headersOf(recorded.calls[0])["anthropic-version"]).toBe("2023-06-01");
    expect(bodyOf(recorded.calls[0]).system).toBe("Be brief");
    expect(bodyOf(recorded.calls[0]).max_tokens).toBe(4096);
    expect(result).toEqual({
      text: "Hi",
      reasoning: "hmm",
      toolCalls: [{ name: "file_search", args: { query: "auth" } }],
      tokens: { input: 3, output: 4 },
    });
  });

  it("joins Gemini parts and keeps the key out of a transport error", async () => {
    const recorded = recordingFetch(
      sse([
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "think", thought: true },
                  { text: "Hi" },
                  { functionCall: { name: "file_search", args: { query: "auth" } } },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3 },
        }),
      ]),
    );
    const result = await createProvider({
      provider: "gemini",
      model: "gemini-2.0-flash",
      apiKey: "secret-key",
      fetch: recorded.fetch,
    }).complete({ messages: [{ role: "assistant", content: "done" }] });
    expect(recorded.calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse",
    );
    expect(headersOf(recorded.calls[0])["x-goog-api-key"]).toBe("secret-key");
    expect(recorded.calls[0]?.url).not.toContain("key=");
    expect(recorded.calls[0]?.url).not.toContain("secret-key");
    expect(bodyOf(recorded.calls[0]).contents).toEqual([{ role: "model", parts: [{ text: "done" }] }]);
    expect(result).toEqual({
      text: "Hi",
      reasoning: "think",
      toolCalls: [{ name: "file_search", args: { query: "auth" } }],
      tokens: { input: 2, output: 3 },
    });

    const leaking: typeof fetch = (input) =>
      Promise.reject(new Error(`connect failed ${requestUrl(input)} Authorization Bearer secret-key`));
    const failure = createProvider({
      provider: "gemini",
      model: "gemini-2.0-flash",
      apiKey: "secret-key",
      fetch: leaking,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    await expect(failure).rejects.toBeInstanceOf(AgentProviderError);
    await expect(failure).rejects.toThrow("Provider request failed.");
    await failure.catch((error: unknown) => {
      expect(error instanceof AgentProviderError ? error.message : "").not.toContain("secret-key");
      expect(error instanceof AgentProviderError ? error.message : "").not.toContain("Authorization");
    });
  });

  it("calls Ollama without a key and reads NDJSON", async () => {
    const recorded = recordingFetch(
      [
        JSON.stringify({
          message: {
            content: "Hi",
            thinking: "hmm",
            tool_calls: [{ function: { name: "file_search", arguments: { query: "auth" } } }],
          },
          done: false,
        }),
        JSON.stringify({ done: true, prompt_eval_count: 1, eval_count: 2 }),
      ].join("\n"),
    );
    const result = await createProvider({
      provider: "ollama",
      model: "llama3.1",
      fetch: recorded.fetch,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(recorded.calls[0]?.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(headersOf(recorded.calls[0]).authorization).toBeUndefined();
    expect(result).toEqual({
      text: "Hi",
      reasoning: "hmm",
      toolCalls: [{ name: "file_search", args: { query: "auth" } }],
      tokens: { input: 1, output: 2 },
    });
  });

  it("rejects a bad baseUrl before fetch and calls the fixed provider paths", async () => {
    const message = "Provider baseUrl must be https, or http on localhost.";
    const blocked = ["http://10.0.0.5", "file:///etc/passwd", "http://127.0.0.1:11434@evil.example"];
    for (const baseUrl of blocked) {
      let called = false;
      const fetchImpl: typeof fetch = () => {
        called = true;
        return Promise.resolve(new Response(""));
      };
      const error = await Promise.resolve()
        .then(() =>
          createProvider({
            provider: "openai",
            model: "gpt-4o",
            apiKey: "secret-key",
            baseUrl,
            fetch: fetchImpl,
          }).complete({ messages: [{ role: "user", content: "hi" }] }),
        )
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AgentProviderError);
      expect(error instanceof Error ? error.message : "").toBe(message);
      expect(error instanceof Error ? error.message : "").not.toContain("passwd");
      expect(error instanceof Error ? error.message : "").not.toContain("evil.example");
      expect(called).toBe(false);
    }

    const groq = recordingFetch("data: [DONE]\n\n");
    await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      baseUrl: "https://api.groq.com/openai/v1",
      fetch: groq.fetch,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(groq.calls[0]?.url).toBe("https://api.groq.com/openai/v1/chat/completions");

    const ollama = recordingFetch('{"done":true}\n');
    await createProvider({
      provider: "ollama",
      model: "llama3.1",
      baseUrl: "http://127.0.0.1:11434",
      fetch: ollama.fetch,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(ollama.calls[0]?.url).toBe("http://127.0.0.1:11434/api/chat");
  });

  it("reports HTTP status without the response body", async () => {
    const recorded = recordingFetch("secret-key", 401);
    const error = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: recorded.fetch,
    })
      .complete({ messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof AgentProviderError ? error.status : undefined).toBe(401);
    expect(error instanceof Error ? error.message : "").not.toContain("secret-key");
  });
});
