import { AgentProviderError, scrubProviderError } from "../provider-error.js";

export type ProviderCall = {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  apiKey?: string;
};

export async function postJson(call: ProviderCall): Promise<Response> {
  if (call.signal?.aborted) throw new AgentProviderError("aborted");
  let response: Response;
  try {
    response = await call.fetchImpl(call.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...call.headers },
      body: JSON.stringify(call.body),
      signal: call.signal,
    });
  } catch (error) {
    throw scrubProviderError(error, call.apiKey);
  }
  if (!response.ok) {
    throw new AgentProviderError(`Provider request failed (${response.status}).`, response.status);
  }
  return response;
}

export async function* readSseData(response: Response, apiKey?: string): AsyncGenerator<string> {
  let buffer = "";
  for await (const piece of readText(response, apiKey)) {
    buffer += piece;
    buffer = buffer.replace(/\r\n/g, "\n");
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const data = sseData(block);
      if (data !== undefined) yield data;
    }
  }
  buffer = buffer.replace(/\r\n/g, "\n");
  if (buffer.trim().length > 0) {
    const data = sseData(buffer);
    if (data !== undefined) yield data;
  }
}

export async function* readNdjson(response: Response, apiKey?: string): AsyncGenerator<string> {
  let buffer = "";
  for await (const piece of readText(response, apiKey)) {
    buffer += piece;
    buffer = buffer.replace(/\r\n/g, "\n");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim().length > 0) yield line;
    }
  }
  if (buffer.trim().length > 0) yield buffer;
}

export function parsePayload(data: string): unknown {
  try {
    return JSON.parse(data) as unknown;
  } catch {
    throw new AgentProviderError("Provider response could not be parsed.");
  }
}

export function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function sseData(block: string): string | undefined {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trimStart());
  if (data.length === 0) return undefined;
  return data.join("\n");
}

async function* readText(response: Response, apiKey?: string): AsyncGenerator<string> {
  if (response.body === null) {
    throw new AgentProviderError("Provider response has no body.", response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      const bytes: unknown = step.value;
      if (!(bytes instanceof Uint8Array)) continue;
      yield decoder.decode(bytes, { stream: true });
    }
    const end = decoder.decode();
    if (end.length > 0) yield end;
  } catch (error) {
    throw scrubProviderError(error, apiKey);
  } finally {
    reader.releaseLock();
  }
}
