import type { AgentModelRequest, AgentModelResult, AgentProvider, AgentToolCall } from "./provider-types.js";
import type { TokenUsage } from "./types.js";

export type ProviderRunHandlers = {
  provider: AgentProvider;
  request: AgentModelRequest;
  /** When false, text is kept until the provider stream ends, then painted once. */
  paintEach: boolean;
  ensureStarted(): void;
  write(chunk: string): void;
  flush(text: string): void;
  reason(text: string): void;
  tool(name: string, args: unknown): void;
  complete(tokens: TokenUsage): void;
};

/** Paint one provider stream into the agent block. Does not run tools or call `provider.complete`. */
export async function paintProviderRun(input: ProviderRunHandlers): Promise<AgentModelResult> {
  input.ensureStarted();
  let text = "";
  let reasoning = "";
  const toolCalls: AgentToolCall[] = [];
  let tokens: TokenUsage | undefined;
  let buffered = "";
  for await (const chunk of input.provider.stream(input.request)) {
    if (chunk.kind === "text") {
      if (chunk.text.length === 0) continue;
      text += chunk.text;
      if (input.paintEach) input.write(chunk.text);
      else buffered += chunk.text;
    } else if (chunk.kind === "reasoning") {
      reasoning += chunk.text;
      input.reason(chunk.text);
    } else if (chunk.kind === "tool_call") {
      toolCalls.push({ name: chunk.name, args: chunk.args });
      input.tool(chunk.name, chunk.args);
    } else {
      tokens = chunk.tokens;
    }
  }
  if (!input.paintEach) input.flush(buffered);
  if (tokens !== undefined) input.complete(tokens);
  const result: AgentModelResult = { text, toolCalls };
  if (reasoning.length > 0) result.reasoning = reasoning;
  if (tokens !== undefined) result.tokens = tokens;
  return result;
}
