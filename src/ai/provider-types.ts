import type { TokenUsage } from "./types.js";

export type AgentMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
};

export type AgentToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AgentModelRequest = {
  messages: AgentMessage[];
  tools?: AgentToolSpec[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
};

export type AgentToolCall = {
  name: string;
  args: unknown;
};

export type AgentModelResult = {
  text: string;
  reasoning?: string;
  toolCalls: AgentToolCall[];
  tokens?: TokenUsage;
};

export type AgentModelChunk =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "tool_call"; name: string; args: unknown }
  | { kind: "usage"; tokens: TokenUsage };

export type AgentProvider = {
  name: string;
  model: string;
  complete(request: AgentModelRequest): Promise<AgentModelResult>;
  stream(request: AgentModelRequest): AsyncIterable<AgentModelChunk>;
};

export type CreateProviderOptions = {
  provider: string;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
};

export type AgentProviderContext = {
  model: string;
  apiKey?: string;
  baseUrl: string;
  fetch: typeof fetch;
  signal?: AbortSignal;
};

export type AgentProviderAdapter = {
  name: string;
  defaultBaseUrl: string;
  requiresKey: boolean;
  stream(request: AgentModelRequest, context: AgentProviderContext): AsyncIterable<AgentModelChunk>;
};
