import { AgentProviderError } from "./provider-error.js";
import type {
  AgentModelChunk,
  AgentModelResult,
  AgentProvider,
  CreateProviderOptions,
} from "./provider-types.js";
import type { TokenUsage } from "./types.js";
import { anthropicStream } from "./providers/anthropic.js";
import type { ProviderContext } from "./providers/context.js";
import { geminiStream } from "./providers/gemini.js";
import { ollamaStream } from "./providers/ollama.js";
import { openAiStream } from "./providers/openai.js";
import type { AgentModelRequest } from "./provider-types.js";

type ProviderAdapter = {
  name: string;
  defaultBaseUrl: string;
  requiresKey: boolean;
  stream(request: AgentModelRequest, context: ProviderContext): AsyncIterable<AgentModelChunk>;
};

const adapters = new Map<string, ProviderAdapter>(
  (
    [
      ["openai", "https://api.openai.com/v1", true, openAiStream],
      ["anthropic", "https://api.anthropic.com/v1", true, anthropicStream],
      ["gemini", "https://generativelanguage.googleapis.com/v1beta", true, geminiStream],
      ["ollama", "http://127.0.0.1:11434", false, ollamaStream],
    ] as const
  ).map(([name, defaultBaseUrl, requiresKey, stream]) => [
    name,
    { name, defaultBaseUrl, requiresKey, stream },
  ]),
);

/** Build a fetch client. Unknown names and missing cloud keys throw before any request. */
export function createProvider(options: CreateProviderOptions): AgentProvider {
  const adapter = adapters.get(options.provider);
  if (adapter === undefined) {
    throw new AgentProviderError(`Unknown provider "${options.provider}".`);
  }
  const apiKey = options.apiKey?.trim();
  if (adapter.requiresKey && (apiKey === undefined || apiKey.length === 0)) {
    throw new AgentProviderError(`Missing API key for ${adapter.name}.`);
  }
  const baseUrl = (options.baseUrl?.trim() || adapter.defaultBaseUrl).replace(/\/+$/, "");
  const key = apiKey !== undefined && apiKey.length > 0 ? apiKey : undefined;

  function context(): ProviderContext {
    return { model: options.model, apiKey: key, baseUrl, fetchImpl: resolveFetch(options.fetch) };
  }

  return {
    name: adapter.name,
    model: options.model,
    stream(request: AgentModelRequest): AsyncIterable<AgentModelChunk> {
      return adapter.stream(request, context());
    },
    async complete(request: AgentModelRequest): Promise<AgentModelResult> {
      return joinChunks(adapter.stream(request, context()));
    },
  };
}

function resolveFetch(override: typeof fetch | undefined): typeof fetch {
  const impl = override ?? globalThis.fetch;
  if (typeof impl !== "function") {
    throw new AgentProviderError("Global fetch is unavailable.");
  }
  return impl;
}

async function joinChunks(chunks: AsyncIterable<AgentModelChunk>): Promise<AgentModelResult> {
  let text = "";
  let reasoning = "";
  const toolCalls: AgentModelResult["toolCalls"] = [];
  let tokens: TokenUsage | undefined;
  for await (const chunk of chunks) {
    if (chunk.kind === "text") text += chunk.text;
    else if (chunk.kind === "reasoning") reasoning += chunk.text;
    else if (chunk.kind === "tool_call") toolCalls.push({ name: chunk.name, args: chunk.args });
    else tokens = chunk.tokens;
  }
  const result: AgentModelResult = { text, toolCalls };
  if (reasoning.length > 0) result.reasoning = reasoning;
  if (tokens !== undefined) result.tokens = tokens;
  return result;
}
