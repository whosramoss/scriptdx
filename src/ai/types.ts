import type { AgentModelRequest, AgentModelResult, AgentProvider } from "./provider-types.js";

/** Theme for one agent block. `"minimal"` omits the runtime banner. */
export type AgentThemeName = "default" | "minimal";

/** Caller-supplied token totals. This package does not count tokens. */
export type TokenUsage = {
  input: number;
  output: number;
};

/** Optional close payload for {@link AgentUI.complete}. */
export type AgentSummary = {
  tokens?: TokenUsage;
};

/** USD-style rates used only when the host passes them. */
export type AgentPricing = {
  currency: string;
  inputPerMillion: number;
  outputPerMillion: number;
};

/** One built-in model rate. An estimate, not a provider invoice. */
export type ModelRate = {
  id: string;
  currency: "USD";
  inputPerMillion: number;
  outputPerMillion: number;
};

/** Options shared by a session. `stream` defaults to stdout. */
export type AgentSessionOptions = {
  theme?: AgentThemeName;
  stream?: NodeJS.WritableStream;
  /** Wins over {@link AgentSessionOptions.model} for every agent that does not pass its own pricing. */
  pricing?: AgentPricing;
  /** Built-in rate id used when `pricing` is omitted. Exact, case-sensitive match. */
  model?: string;
  input?: NodeJS.ReadableStream;
};

/** Per-agent rate. `pricing` wins over `model`. Both win over the session values. */
export type AgentOwnOptions = {
  model?: string;
  pricing?: AgentPricing;
};

/** Options for {@link createAgentUI}. */
export type AgentUIOptions = AgentSessionOptions & {
  name: string;
};

/** Status of one tool row. */
export type ToolStatus = "running" | "completed" | "failed";

/** Update written by {@link AgentUI.tool}. Does not run the tool. */
export type ToolUpdate = {
  status: ToolStatus;
  args?: unknown;
  result?: string;
};

/** Field list rendered as a table by {@link AgentUI.show}. */
export type AgentSchema = {
  name: string;
  fields: Array<{ name: string; type: string; required?: boolean }>;
};

/** Structured value drawn inside the agent block. */
export type AgentOutput = {
  title?: string;
  json?: unknown;
  table?: { header: string[]; rows: string[][] };
  schema?: AgentSchema;
};

/** Event kinds recorded by {@link AgentUI.timeline}. */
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

/** One local check. `evaluate` does not fetch or read the session. */
export type AgentCheck =
  | { name?: string; kind: "includes"; text: string }
  | { name?: string; kind: "excludes"; text: string }
  | { name?: string; kind: "json"; schema: AgentSchema }
  | { name?: string; kind: "maxTokens"; limit: number; usage: TokenUsage };

/** One check result. `value` is from 0 to 1. `name` falls back to `kind`. */
export type AgentScore = {
  name: string;
  kind: AgentCheck["kind"];
  value: number;
  detail?: string;
};

/** One timeline entry. `at` is milliseconds since the agent's first `start`. */
export type AgentEvent = {
  at: number;
  agent: string;
  kind: AgentEventKind;
  label: string;
  detail?: string;
};

/** Terminal UI for one named agent. */
export type AgentUI = {
  start(message: string): void;
  progress(message: string): void;
  reason(text: string): void;
  complete(summary?: AgentSummary): void;
  tool(name: string, update: ToolUpdate): void;
  write(chunk: string): void;
  stream(chunks: AsyncIterable<string>): Promise<void>;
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

/** Owns the screen and vends one {@link AgentUI} per name. */
export type AgentSession = {
  agent(name: string, own?: AgentOwnOptions): AgentUI;
};
