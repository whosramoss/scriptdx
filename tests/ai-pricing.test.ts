import { afterEach, describe, expect, it } from "vitest";
import { setColorEnabled } from "../src/colors.js";
import { createAgentSession, createAgentUI, lookupModelRate, modelRates } from "../src/ai/index.js";
import type { TokenUsage } from "../src/ai/types.js";

const tokens: TokenUsage = { input: 1200, output: 840 };

function mockStream(target: string[]): NodeJS.WritableStream {
  return {
    write(chunk: string | Uint8Array): boolean {
      target.push(String(chunk));
      return true;
    },
  } as NodeJS.WriteStream;
}

function text(chunks: string[]): string {
  return chunks.join("");
}

afterEach(() => {
  setColorEnabled(true);
});

describe("model rate cost", () => {
  it("uses the built-in claude-sonnet rate when pricing is omitted", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      model: "claude-sonnet",
      stream: mockStream(chunks),
    });

    agent.complete({ tokens });

    expect(text(chunks)).toBe(
      ["Tokens: 2,040", "  input: 1,200", "  output: 840", "Cost: USD 0.0162", ""].join("\n"),
    );
  });

  it("prints a zero cost for llama3.1 and nothing for an unknown or tagged id", () => {
    setColorEnabled(false);
    const known: string[] = [];
    const unknown: string[] = [];
    const tagged: string[] = [];
    const dated: string[] = [];
    const shifted: string[] = [];

    createAgentUI({ name: "A", model: "llama3.1", stream: mockStream(known) }).complete({ tokens });
    createAgentUI({ name: "B", model: "gpt-4o-2024-08-06", stream: mockStream(unknown) }).complete({
      tokens,
    });
    createAgentUI({ name: "C", model: "llama3.1:latest", stream: mockStream(tagged) }).complete({
      tokens,
    });
    createAgentUI({ name: "D", model: "GPT-4o", stream: mockStream(dated) }).complete({ tokens });
    createAgentUI({ name: "E", stream: mockStream(shifted) }).complete({ tokens });

    expect(text(known)).toContain("Cost: USD 0.0000\n");
    expect(text(unknown)).not.toContain("Cost:");
    expect(text(tagged)).not.toContain("Cost:");
    expect(text(dated)).not.toContain("Cost:");
    expect(text(shifted)).not.toContain("Cost:");
    expect(text(unknown)).toContain("Tokens: 2,040\n");
  });

  it("lets caller pricing replace the table", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      model: "claude-sonnet",
      pricing: { currency: "EUR", inputPerMillion: 3, outputPerMillion: 15 },
      stream: mockStream(chunks),
    });

    agent.complete({ tokens });

    expect(text(chunks)).toContain("Cost: EUR 0.0162\n");
  });

  it("uses the session model until an agent passes its own", () => {
    setColorEnabled(false);
    const sessionChunks: string[] = [];
    const session = createAgentSession({
      model: "gpt-4o",
      stream: mockStream(sessionChunks),
    });
    session.agent("Documentation Agent").complete({ tokens });

    const ownChunks: string[] = [];
    const own = createAgentSession({
      model: "gpt-4o",
      stream: mockStream(ownChunks),
    });
    own.agent("Documentation Agent", { model: "claude-sonnet" }).complete({ tokens });

    expect(text(sessionChunks)).toContain("Cost: USD 0.0114\n");
    expect(text(ownChunks)).toContain("Cost: USD 0.0162\n");
  });

  it("keeps session pricing ahead of an agent model", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const session = createAgentSession({
      model: "claude-sonnet",
      pricing: { currency: "USD", inputPerMillion: 0, outputPerMillion: 0 },
      stream: mockStream(chunks),
    });
    session.agent("Documentation Agent", { model: "gpt-4o" }).complete({ tokens });
    expect(text(chunks)).toContain("Cost: USD 0.0000\n");
  });

  it("looks up ids by exact match and exports the table", () => {
    expect(lookupModelRate("gpt-4o")?.inputPerMillion).toBe(2.5);
    expect(lookupModelRate("gpt-4o-mini")?.outputPerMillion).toBe(0.6);
    expect(lookupModelRate("gemini-2.0-flash")?.inputPerMillion).toBe(0.1);
    expect(lookupModelRate("claude-haiku")).toEqual({
      id: "claude-haiku",
      currency: "USD",
      inputPerMillion: 1,
      outputPerMillion: 5,
    });
    expect(lookupModelRate("gpt-4o-2024-08-06")).toBeUndefined();
    expect(modelRates).toHaveLength(6);
  });
});
