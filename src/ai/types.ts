import type { AgentModelRequest, AgentModelResult, AgentProvider } from "./provider-types.js";

export type AgentThemeName = "default" | "minimal";

export type TokenUsage = {
  input: number;
  output: number;
};

export type AgentSummary = {
  tokens?: TokenUsage;
};

export type AgentPricing = {
  currency: string;
  inputPerMillion: number;
  outputPerMillion: number;
};

export type ModelRate = {
  id: string;
  currency: "USD";
  inputPerMillion: number;
  outputPerMillion: number;
};

export type AgentSessionOptions = {
  theme?: AgentThemeName;
  stream?: NodeJS.WritableStream;
  pricing?: AgentPricing;
  model?: string;
  input?: NodeJS.ReadableStream;
};

export type AgentOwnOptions = {
  model?: string;
  pricing?: AgentPricing;
};

export type AgentUIOptions = AgentSessionOptions & {
  name: string;
};

export type ToolStatus = "running" | "completed" | "failed";

export type ToolUpdate = {
  status: ToolStatus;
  args?: unknown;
  result?: string;
};

export type AgentSchema = {
  name: string;
  fields: Array<{ name: string; type: string; required?: boolean }>;
};

export type AgentOutput = {
  title?: string;
  json?: unknown;
  table?: { header: string[]; rows: string[][] };
  schema?: AgentSchema;
};

export type AgentEventKind =
  | "start"
  | "progress"
  | "reasoning"
  | "tool"
  | "stream"
  | "output"
  | "approval"
  | "handoff"
  | "score"
  | "complete";

export type AgentCheck =
  | { name?: string; kind: "includes"; text: string }
  | { name?: string; kind: "excludes"; text: string }
  | { name?: string; kind: "json"; schema: AgentSchema }
  | { name?: string; kind: "maxTokens"; limit: number; usage: TokenUsage };

export type AgentScore = {
  name: string;
  kind: AgentCheck["kind"];
  value: number;
  detail?: string;
};

export type AgentEvent = {
  at: number;
  agent: string;
  kind: AgentEventKind;
  label: string;
  detail?: string;
};

export type AgentStreamChunks = Iterable<string> | AsyncIterable<string>;

export type AgentUI = {
  start(message: string): void;
  progress(message: string): void;
  reason(text: string): void;
  complete(summary?: AgentSummary): void;
  tool(name: string, update: ToolUpdate): void;
  write(chunk: string): void;
  stream(chunks: AgentStreamChunks): Promise<void>;
  run(
    provider: AgentProvider,
    request: AgentModelRequest,
    options?: { stream?: boolean },
  ): Promise<AgentModelResult>;
  show(value: AgentOutput): void;
  score(result: AgentScore): void;
  timeline(): AgentEvent[];
  approve(action: string): Promise<boolean>;
};

export type AgentSession = {
  agent(name: string, own?: AgentOwnOptions): AgentUI;
};
