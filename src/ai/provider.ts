import { AgentProviderError } from "./provider-error.js";
import type {
  AgentModelChunk,
  AgentModelRequest,
  AgentModelResult,
  AgentProvider,
  AgentProviderAdapter,
  AgentProviderContext,
  CreateProviderOptions,
} from "./provider-types.js";
import type { TokenUsage } from "./types.js";
import { anthropicStream } from "./providers/anthropic.js";
import { geminiStream } from "./providers/gemini.js";
import { ollamaStream } from "./providers/ollama.js";
import { openAiStream } from "./providers/openai.js";

const builtinNames = ["openai", "anthropic", "gemini", "ollama"] as const;

const originals = new Map<string, AgentProviderAdapter>();
const adapters = new Map<string, AgentProviderAdapter>();
const customOrder: string[] = [];
const replacedBuiltins = new Set<string>();

for (const adapter of [
  { name: "openai", defaultBaseUrl: "https://api.openai.com/v1", requiresKey: true, stream: openAiStream },
  { name: "anthropic", defaultBaseUrl: "https://api.anthropic.com/v1", requiresKey: true, stream: anthropicStream },
  {
    name: "gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
    stream: geminiStream,
  },
  { name: "ollama", defaultBaseUrl: "http://127.0.0.1:11434", requiresKey: false, stream: ollamaStream },
] satisfies AgentProviderAdapter[]) {
  originals.set(adapter.name, adapter);
  adapters.set(adapter.name, adapter);
}

/** Store an adapter by name. The same name replaces the previous adapter, including a built-in. */
export function registerProvider(adapter: AgentProviderAdapter): void {
  if (isBuiltinName(adapter.name)) {
    if (matchesOriginal(adapter)) replacedBuiltins.delete(adapter.name);
    else replacedBuiltins.add(adapter.name);
  } else if (!adapters.has(adapter.name)) {
    customOrder.push(adapter.name);
  }
  adapters.set(adapter.name, adapter);
}

/** Built-ins that were not replaced, then other names in registration order. */
export function listProviders(): readonly string[] {
  const head = builtinNames.filter((name) => adapters.has(name) && !replacedBuiltins.has(name));
  return [...head, ...customOrder];
}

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

  function context(request: AgentModelRequest): AgentProviderContext {
    return {
      model: options.model,
      apiKey: key,
      baseUrl,
      fetch: resolveFetch(options.fetch),
      signal: request.signal,
    };
  }

  return {
    name: adapter.name,
    model: options.model,
    stream(request: AgentModelRequest): AsyncIterable<AgentModelChunk> {
      return adapter.stream(request, context(request));
    },
    async complete(request: AgentModelRequest): Promise<AgentModelResult> {
      return joinChunks(adapter.stream(request, context(request)));
    },
  };
}

function isBuiltinName(name: string): boolean {
  return (builtinNames as readonly string[]).includes(name);
}

function matchesOriginal(adapter: AgentProviderAdapter): boolean {
  const original = originals.get(adapter.name);
  if (original === undefined) return false;
  return (
    adapter.stream === original.stream &&
    adapter.defaultBaseUrl === original.defaultBaseUrl &&
    adapter.requiresKey === original.requiresKey
  );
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
