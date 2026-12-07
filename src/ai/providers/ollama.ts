import type { AgentModelChunk, AgentModelRequest } from "../provider-types.js";
import { isRecord, parseToolArgs, reasoningChunk, textChunk } from "./args.js";
import type { ProviderContext } from "./context.js";
import { optionalNumber, parsePayload, postJson, readNdjson } from "./http.js";

export async function* ollamaStream(
  request: AgentModelRequest,
  context: ProviderContext,
): AsyncGenerator<AgentModelChunk> {
  const body: Record<string, unknown> = {
    model: context.model,
    messages: request.messages.map((message) => {
      const out: Record<string, unknown> = { role: message.role, content: message.content };
      if (message.name !== undefined) out.name = message.name;
      return out;
    }),
    stream: true,
  };
  if (request.temperature !== undefined) body.options = { temperature: request.temperature };
  if (request.tools !== undefined) {
    body.tools = request.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }
  const response = await postJson({
    url: `${context.baseUrl}/api/chat`,
    headers: {},
    body,
    fetchImpl: context.fetch,
    signal: request.signal ?? context.signal,
    apiKey: context.apiKey,
  });
  for await (const line of readNdjson(response, context.apiKey)) {
    const payload = parsePayload(line);
    if (!isRecord(payload)) continue;
    const message = isRecord(payload.message) ? payload.message : undefined;
    const content = textChunk(typeof message?.content === "string" ? message.content : "");
    if (content !== undefined) yield content;
    const thought = reasoningChunk(typeof message?.thinking === "string" ? message.thinking : "");
    if (thought !== undefined) yield thought;
    yield* toolCalls(message?.tool_calls);
    if (payload.done === true) {
      const input = optionalNumber(payload.prompt_eval_count);
      const output = optionalNumber(payload.eval_count);
      if (input !== undefined || output !== undefined) {
        yield { kind: "usage", tokens: { input: input ?? 0, output: output ?? 0 } };
      }
    }
  }
}

function* toolCalls(value: unknown): Generator<AgentModelChunk> {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (!isRecord(item)) continue;
    const fn = isRecord(item.function) ? item.function : item;
    if (typeof fn.name !== "string") continue;
    yield { kind: "tool_call", name: fn.name, args: parseToolArgs(fn.arguments) };
  }
}
