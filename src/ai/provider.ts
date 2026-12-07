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
const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const allowedPaths = new Set(["/", "/v1", "/openai/v1", "/v1beta"]);
const baseUrlMessage = "Provider baseUrl must be https, or http on localhost.";

const originals = new Map<string, AgentProviderAdapter>();
const adapters = new Map<string, AgentProviderAdapter>();
const customOrder: string[] = [];
const replacedBuiltins = new Set<string>();

for (const adapter of [
  {
    name: "openai",
    defaultBaseUrl: "https://api.openai.com/v1",
    requiresKey: true,
    stream: openAiStream,
  },
  {
    name: "anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    requiresKey: true,
    stream: anthropicStream,
  },
  {
    name: "gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
    stream: geminiStream,
  },
  {
    name: "ollama",
    defaultBaseUrl: "http://127.0.0.1:11434",
    requiresKey: false,
    stream: ollamaStream,
  },
] satisfies AgentProviderAdapter[]) {
  originals.set(adapter.name, adapter);
  adapters.set(adapter.name, adapter);
}

/**
 * Registers an adapter on the process-wide map. A session does not keep its own copy.
 * The same name replaces the previous adapter, including a built-in.
 * A test that replaces a built-in registers the original adapter again
 * (`name`, `defaultBaseUrl`, `requiresKey`, and `stream`) before another test in the process runs.
 */
export function registerProvider(adapter: AgentProviderAdapter): void {
  if (isBuiltinName(adapter.name)) {
    if (matchesOriginal(adapter)) replacedBuiltins.delete(adapter.name);
    else replacedBuiltins.add(adapter.name);
  } else if (!adapters.has(adapter.name)) {
    customOrder.push(adapter.name);
  }
  adapters.set(adapter.name, adapter);
}

export function listProviders(): readonly string[] {
  const head = builtinNames.filter(
    (name) => adapters.has(name) && !replacedBuiltins.has(name),
  );
  return [...head, ...customOrder];
}

export function createProvider(options: CreateProviderOptions): AgentProvider {
  const adapter = adapters.get(options.provider);
  if (adapter === undefined) {
    throw new AgentProviderError(`Unknown provider "${options.provider}".`);
  }
  const apiKey = options.apiKey?.trim();
  if (adapter.requiresKey && (apiKey === undefined || apiKey.length === 0)) {
    throw new AgentProviderError(`Missing API key for ${adapter.name}.`);
  }
  const baseUrl = assertBaseUrl(
    options.baseUrl?.trim() || adapter.defaultBaseUrl,
  );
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

export function assertBaseUrl(value: string): string {
  if (pathHasDotSegment(value)) throw new AgentProviderError(baseUrlMessage);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AgentProviderError(baseUrlMessage);
  }
  const path =
    url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const open =
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    allowedPaths.has(path) &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" && loopbackHosts.has(url.hostname)));
  if (!open) throw new AgentProviderError(baseUrlMessage);
  return path === "/" ? url.origin : `${url.origin}${path}`;
}

function pathHasDotSegment(value: string): boolean {
  const authority = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(value);
  const rest = authority === null ? value : value.slice(authority[0].length);
  const path = rest.split(/[?#]/)[0] ?? "";
  return path
    .split("/")
    .some((segment) => segment === ".." || segment.toLowerCase() === "%2e%2e");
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

async function joinChunks(
  chunks: AsyncIterable<AgentModelChunk>,
): Promise<AgentModelResult> {
  let text = "";
  let reasoning = "";
  const toolCalls: AgentModelResult["toolCalls"] = [];
  let tokens: TokenUsage | undefined;
  for await (const chunk of chunks) {
    if (chunk.kind === "text") text += chunk.text;
    else if (chunk.kind === "reasoning") reasoning += chunk.text;
    else if (chunk.kind === "tool_call")
      toolCalls.push({ name: chunk.name, args: chunk.args });
    else tokens = chunk.tokens;
  }
  const result: AgentModelResult = { text, toolCalls };
  if (reasoning.length > 0) result.reasoning = reasoning;
  if (tokens !== undefined) result.tokens = tokens;
  return result;
}
