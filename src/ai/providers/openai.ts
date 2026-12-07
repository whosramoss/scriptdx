import type { AgentMessage, AgentModelChunk, AgentModelRequest } from "../provider-types.js";
import { isRecord, parseToolArgs, textChunk } from "./args.js";
import { optionalNumber, parsePayload, postJson, readSseData } from "./http.js";
import type { ProviderContext } from "./context.js";

type PendingTool = { name: string; args: string };

export async function* openAiStream(
  request: AgentModelRequest,
  context: ProviderContext,
): AsyncGenerator<AgentModelChunk> {
  const response = await postJson({
    url: `${context.baseUrl}/chat/completions`,
    headers: { authorization: `Bearer ${context.apiKey ?? ""}` },
    body: openAiBody(request, context.model),
    fetchImpl: context.fetch,
    signal: request.signal ?? context.signal,
    apiKey: context.apiKey,
  });
  const pending = new Map<number, PendingTool>();
  for await (const data of readSseData(response, context.apiKey)) {
    if (data.trim() === "[DONE]") continue;
    const payload = parsePayload(data);
    if (!isRecord(payload)) continue;
    const usage = usageChunk(payload.usage);
    if (usage !== undefined) yield usage;
    const choice = firstChoice(payload.choices);
    const delta = isRecord(choice?.delta) ? choice.delta : undefined;
    const content = textChunk(typeof delta?.content === "string" ? delta.content : "");
    if (content !== undefined) yield content;
    collectToolDeltas(pending, delta?.tool_calls);
  }
  for (const index of [...pending.keys()].sort((left, right) => left - right)) {
    const call = pending.get(index);
    if (call === undefined || call.name.length === 0) continue;
    yield { kind: "tool_call", name: call.name, args: parseToolArgs(call.args) };
  }
}

function openAiBody(request: AgentModelRequest, model: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: request.messages.map(openAiMessage),
    stream: true,
    stream_options: { include_usage: true },
  };
  if (request.tools !== undefined) {
    body.tools = request.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
  return body;
}

function openAiMessage(message: AgentMessage): Record<string, unknown> {
  const out: Record<string, unknown> = { role: message.role, content: message.content };
  if (message.name !== undefined) out.name = message.name;
  return out;
}

function firstChoice(value: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(value)) return undefined;
  return isRecord(value[0]) ? value[0] : undefined;
}

function usageChunk(value: unknown): AgentModelChunk | undefined {
  if (!isRecord(value)) return undefined;
  const input = optionalNumber(value.prompt_tokens);
  const output = optionalNumber(value.completion_tokens);
  if (input === undefined && output === undefined) return undefined;
  return { kind: "usage", tokens: { input: input ?? 0, output: output ?? 0 } };
}

function collectToolDeltas(pending: Map<number, PendingTool>, value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (!isRecord(item)) continue;
    const index = optionalNumber(item.index) ?? pending.size;
    const current = pending.get(index) ?? { name: "", args: "" };
    const fn = isRecord(item.function) ? item.function : undefined;
    if (typeof fn?.name === "string") current.name = fn.name;
    if (typeof fn?.arguments === "string") current.args += fn.arguments;
    pending.set(index, current);
  }
}
