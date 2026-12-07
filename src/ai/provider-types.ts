import type { TokenUsage } from "./types.js";

/** Text message. `content` is a string. `role: "tool"` is a result the host already ran. */
export type AgentMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Tool name when `role` is `"tool"`. */
  name?: string;
};

/** Tool the model may ask for. This package does not run it. */
export type AgentToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

/** One model call. `signal` aborts the HTTP request. */
export type AgentModelRequest = {
  messages: AgentMessage[];
  tools?: AgentToolSpec[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
};

/** Tool call returned to the host. `args` is parsed JSON when the payload is valid JSON. */
export type AgentToolCall = {
  name: string;
  args: unknown;
};

/** Joined result of one provider stream. */
export type AgentModelResult = {
  text: string;
  reasoning?: string;
  toolCalls: AgentToolCall[];
  tokens?: TokenUsage;
};

/** One classified piece of a provider stream. Empty text is not emitted. */
export type AgentModelChunk =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "tool_call"; name: string; args: unknown }
  | { kind: "usage"; tokens: TokenUsage };

/** Client for one model. It does not write to the terminal. */
export type AgentProvider = {
  name: string;
  model: string;
  complete(request: AgentModelRequest): Promise<AgentModelResult>;
  stream(request: AgentModelRequest): AsyncIterable<AgentModelChunk>;
};

/** Options for {@link createProvider}. The package does not read `process.env`. */
export type CreateProviderOptions = {
  provider: string;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
};

/** Transport for one provider call. The key stays here, never in an error message. */
export type AgentProviderContext = {
  model: string;
  apiKey?: string;
  baseUrl: string;
  fetch: typeof fetch;
  signal?: AbortSignal;
};

/** Parser registered under a provider name. The registry is process-wide. */
export type AgentProviderAdapter = {
  name: string;
  defaultBaseUrl: string;
  requiresKey: boolean;
  stream(request: AgentModelRequest, context: AgentProviderContext): AsyncIterable<AgentModelChunk>;
};
