import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentProviderError, createProvider } from "../src/ai/index.js";

const limitMessage = "Provider response exceeds 5242880 bytes.";

describe("provider response limits", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects a declared length above 5 MB before reading the body", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode("LEAKED-BODY"));
      },
    });
    const fetchImpl: typeof fetch = () =>
      Promise.resolve(new Response(body, { status: 200, headers: { "content-length": "5242881" } }));
    const error = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: fetchImpl,
    })
      .complete({ messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof Error ? error.message : "").toBe(limitMessage);
    expect(error instanceof Error ? error.message : "").not.toContain("LEAKED-BODY");
    expect(error instanceof AgentProviderError ? error.status : 0).toBeUndefined();
  });

  it("stops reading once the body passes 5 MB", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls <= 5) controller.enqueue(chunk);
        else controller.enqueue(new Uint8Array([1]));
      },
    });
    const fetchImpl: typeof fetch = () => Promise.resolve(new Response(body, { status: 200 }));
    const error = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: fetchImpl,
    })
      .complete({ messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof Error ? error.message : "").toBe(limitMessage);
    expect(error instanceof Error ? error.message : "").not.toContain("http");
    expect(pulls).toBeLessThan(10);
  });

  it("uses the caller signal and does not add a timeout", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const fetchImpl: typeof fetch = (_input, init) => {
      seen = init?.signal ?? undefined;
      return Promise.resolve(new Response("data: [DONE]\n\n", { status: 200 }));
    };
    await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: fetchImpl,
    }).complete({ messages: [{ role: "user", content: "hi" }], signal: controller.signal });
    expect(seen).toBe(controller.signal);
    expect(timeout).not.toHaveBeenCalled();
  });

  it("aborts with aborted when the request has no signal and the deadline fires", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      expect(ms).toBe(60_000);
      return timeout(20);
    });
    const fetchImpl: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (signal === undefined) {
          reject(new Error("missing signal"));
          return;
        }
        const fail = (): void => {
          reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
        };
        if (signal.aborted) {
          fail();
          return;
        }
        signal.addEventListener("abort", fail);
      });
    const error = await createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "secret-key",
      fetch: fetchImpl,
    })
      .complete({ messages: [{ role: "user", content: "hi" }] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error instanceof Error ? error.message : "").toBe("aborted");
    expect(error instanceof AgentProviderError ? error.status : 0).toBeUndefined();
  });
});
