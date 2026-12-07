/** Parse a tool-argument payload. Invalid JSON stays a string and does not throw. */
export function parseToolArgs(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function textChunk(text: string): { kind: "text"; text: string } | undefined {
  return text.length > 0 ? { kind: "text", text } : undefined;
}

export function reasoningChunk(text: string): { kind: "reasoning"; text: string } | undefined {
  return text.length > 0 ? { kind: "reasoning", text } : undefined;
}
