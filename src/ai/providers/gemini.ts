import type { AgentMessage, AgentModelChunk, AgentModelRequest } from "../provider-types.js";
import { isRecord, parseToolArgs, reasoningChunk, textChunk } from "./args.js";
import type { ProviderContext } from "./context.js";
import { optionalNumber, parsePayload, postJson, readSseData } from "./http.js";

export async function* geminiStream(
  request: AgentModelRequest,
  context: ProviderContext,
): AsyncGenerator<AgentModelChunk> {
  const key = encodeURIComponent(context.apiKey ?? "");
  const model = encodeURIComponent(context.model);
  const response = await postJson({
    url: `${context.baseUrl}/models/${model}:streamGenerateContent?alt=sse&key=${key}`,
    headers: {},
    body: geminiBody(request),
    fetchImpl: context.fetch,
    signal: request.signal ?? context.signal,
    apiKey: context.apiKey,
  });
  for await (const data of readSseData(response, context.apiKey)) {
    const payload = parsePayload(data);
    if (!isRecord(payload)) continue;
    yield* partsOf(payload);
    const usage = usageChunk(payload.usageMetadata);
    if (usage !== undefined) yield usage;
  }
}

function geminiBody(request: AgentModelRequest): Record<string, unknown> {
  const system = request.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n");
  const body: Record<string, unknown> = {
    contents: request.messages.filter((message) => message.role !== "system").map(geminiContent),
  };
  if (system.length > 0) body.systemInstruction = { parts: [{ text: system }] };
  const generation: Record<string, unknown> = {};
  if (request.temperature !== undefined) generation.temperature = request.temperature;
  if (request.maxTokens !== undefined) generation.maxOutputTokens = request.maxTokens;
  if (Object.keys(generation).length > 0) body.generationConfig = generation;
  if (request.tools !== undefined) {
    body.tools = [
      {
        functionDeclarations: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      },
    ];
  }
  return body;
}

function geminiContent(message: AgentMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "user",
      parts: [
        {
          functionResponse: {
            name: message.name ?? "tool",
            response: { result: message.content },
          },
        },
      ],
    };
  }
  return {
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }],
  };
}

function* partsOf(payload: Record<string, unknown>): Generator<AgentModelChunk> {
  if (!Array.isArray(payload.candidates)) return;
  const candidates = payload.candidates as readonly unknown[];
  const candidate = candidates[0];
  if (!isRecord(candidate) || !isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) return;
  const parts = candidate.content.parts as readonly unknown[];
  for (const part of parts) {
    if (!isRecord(part)) continue;
    const text = typeof part.text === "string" ? part.text : "";
    if (part.thought === true) {
      const thought = reasoningChunk(text);
      if (thought !== undefined) yield thought;
      continue;
    }
    const spoken = textChunk(text);
    if (spoken !== undefined) yield spoken;
    if (!isRecord(part.functionCall) || typeof part.functionCall.name !== "string") continue;
    yield { kind: "tool_call", name: part.functionCall.name, args: parseToolArgs(part.functionCall.args) };
  }
}

function usageChunk(value: unknown): AgentModelChunk | undefined {
  if (!isRecord(value)) return undefined;
  const input = optionalNumber(value.promptTokenCount);
  const output = optionalNumber(value.candidatesTokenCount);
  if (input === undefined && output === undefined) return undefined;
  return { kind: "usage", tokens: { input: input ?? 0, output: output ?? 0 } };
}
