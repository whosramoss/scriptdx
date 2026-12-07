import type { AgentMessage, AgentModelChunk, AgentModelRequest } from "../provider-types.js";
import type { TokenUsage } from "../types.js";
import { isRecord, parseToolArgs, reasoningChunk, textChunk } from "./args.js";
import type { ProviderContext } from "./context.js";
import { optionalNumber, parsePayload, postJson, readSseData } from "./http.js";

type ToolBlock = { name: string; json: string };

export async function* anthropicStream(
  request: AgentModelRequest,
  context: ProviderContext,
): AsyncGenerator<AgentModelChunk> {
  const response = await postJson({
    url: `${context.baseUrl}/messages`,
    headers: {
      "x-api-key": context.apiKey ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: anthropicBody(request, context.model),
    fetchImpl: context.fetch,
    signal: request.signal ?? context.signal,
    apiKey: context.apiKey,
  });
  const tools = new Map<number, ToolBlock>();
  let usage: TokenUsage | undefined;
  for await (const data of readSseData(response, context.apiKey)) {
    const payload = parsePayload(data);
    if (!isRecord(payload)) continue;
    usage = noteUsage(usage, payload);
    const yielded = chunkFromEvent(payload, tools);
    if (yielded !== undefined) yield yielded;
  }
  for (const index of [...tools.keys()].sort((left, right) => left - right)) {
    const block = tools.get(index);
    if (block === undefined) continue;
    yield { kind: "tool_call", name: block.name, args: parseToolArgs(block.json || "{}") };
  }
  if (usage !== undefined) yield { kind: "usage", tokens: usage };
}

function anthropicBody(request: AgentModelRequest, model: string): Record<string, unknown> {
  const system = request.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n");
  const body: Record<string, unknown> = {
    model,
    max_tokens: request.maxTokens ?? 4096,
    messages: request.messages.filter((message) => message.role !== "system").map(anthropicMessage),
    stream: true,
  };
  if (system.length > 0) body.system = system;
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.tools !== undefined) {
    body.tools = request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));
  }
  return body;
}

function anthropicMessage(message: AgentMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: message.name ?? "", content: message.content }],
    };
  }
  return { role: message.role, content: message.content };
}

function noteUsage(current: TokenUsage | undefined, payload: Record<string, unknown>): TokenUsage | undefined {
  const sources = [payload.message, payload.usage, payload];
  let next = current;
  for (const source of sources) {
    if (!isRecord(source)) continue;
    const nested = isRecord(source.usage) ? source.usage : source;
    const input = optionalNumber(nested.input_tokens);
    const output = optionalNumber(nested.output_tokens);
    if (input === undefined && output === undefined) continue;
    next = { input: input ?? next?.input ?? 0, output: output ?? next?.output ?? 0 };
  }
  return next;
}

function chunkFromEvent(
  payload: Record<string, unknown>,
  tools: Map<number, ToolBlock>,
): AgentModelChunk | undefined {
  const index = optionalNumber(payload.index) ?? 0;
  if (payload.type === "content_block_start" && isRecord(payload.content_block)) {
    const block = payload.content_block;
    if (block.type === "tool_use" && typeof block.name === "string") {
      tools.set(index, { name: block.name, json: "" });
    }
    return undefined;
  }
  if (payload.type !== "content_block_delta" || !isRecord(payload.delta)) return undefined;
  const delta = payload.delta;
  if (delta.type === "text_delta") return textChunk(typeof delta.text === "string" ? delta.text : "");
  if (delta.type === "thinking_delta") {
    return reasoningChunk(typeof delta.thinking === "string" ? delta.thinking : "");
  }
  if (delta.type === "input_json_delta") {
    const block = tools.get(index);
    if (block !== undefined && typeof delta.partial_json === "string") block.json += delta.partial_json;
  }
  return undefined;
}
