import { describe, expect, it } from "vitest";
import { AgentProviderError, createProvider } from "../src/ai/index.js";

const message = "Provider baseUrl must be https, or http on localhost.";

function redirectOf(init: RequestInit | undefined): string {
  if (init === undefined) return "";
  const record = init as unknown as Record<string, unknown>;
  return typeof record.redirect === "string" ? record.redirect : "";
}

function capture(body: string): { called: boolean; url: string; redirect: string; fetchImpl: typeof fetch } {
  const seen = {
    called: false,
    url: "",
    redirect: "",
    fetchImpl: (() => Promise.resolve(new Response(""))) as typeof fetch,
  };
  seen.fetchImpl = (input, init) => {
    seen.called = true;
    seen.url = typeof input === "string" ? input : input instanceof URL ? input.href : "";
    seen.redirect = redirectOf(init);
    return Promise.resolve(new Response(body, { status: 200 }));
  };
  return seen;
}

describe("provider baseUrl", () => {
  it("rejects a non-local http URL, a file URL, and userinfo before fetch", async () => {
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
      expect(error instanceof Error ? error.message : "").not.toContain("evil.example");
      expect(error instanceof Error ? error.message : "").not.toContain("passwd");
      expect(called).toBe(false);
    }
  });

  it("rejects a path that climbs with dot segments", async () => {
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
          baseUrl: "https://api.groq.com/openai/v1/../v1",
          fetch: fetchImpl,
        }).complete({ messages: [{ role: "user", content: "hi" }] }),
      )
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(called).toBe(false);
  });

  it("keeps the provider path on https and on local ollama", async () => {
    const groq = capture("data: [DONE]\n\n");
    await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      baseUrl: "https://api.groq.com/openai/v1",
      fetch: groq.fetchImpl,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(groq.called).toBe(true);
    expect(groq.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(groq.redirect).toBe("error");

    const ollama = capture('{"done":true}\n');
    await createProvider({
      provider: "ollama",
      model: "llama3.1",
      baseUrl: "http://127.0.0.1:11434/",
      fetch: ollama.fetchImpl,
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(ollama.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(ollama.redirect).toBe("error");
  });
});
