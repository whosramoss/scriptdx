import { ansi, styles } from "../colors.js";
import type { AgentPricing, TokenUsage } from "./types.js";

export function isWriteTty(stream: NodeJS.WritableStream): boolean {
  return "isTTY" in stream && (stream as NodeJS.WriteStream).isTTY === true;
}

export function isReadTty(stream: NodeJS.ReadableStream): boolean {
  return "isTTY" in stream && (stream as NodeJS.ReadStream).isTTY === true;
}

export function glyph(symbol: string, color: keyof typeof styles): string {
  return ansi(styles[color], symbol);
}

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function formatHeader(name: string, toolCount: number): string[] {
  return [
    `${glyph("✦", "lightCyan")} SCRIPTDX AI`,
    `Agent: ${name}`,
    `Tools: ${formatCount(toolCount)}`,
  ];
}

export function formatTokenBlock(tokens: TokenUsage, pricing?: AgentPricing): string[] {
  const total = tokens.input + tokens.output;
  const lines = [
    `Tokens: ${formatCount(total)}`,
    `  input: ${formatCount(tokens.input)}`,
    `  output: ${formatCount(tokens.output)}`,
  ];
  if (pricing === undefined) return lines;
  const cost =
    (tokens.input / 1_000_000) * pricing.inputPerMillion +
    (tokens.output / 1_000_000) * pricing.outputPerMillion;
  lines.push(`Cost: ${pricing.currency} ${cost.toFixed(4)}`);
  return lines;
}

export function stripTerminalControls(value: string): string {
  const esc = "\u001b";
  return value
    .replace(new RegExp(`${esc}\\][^\\x07\\x1b]*(?:\\x07|${esc}\\\\)`, "g"), "")
    .replace(new RegExp(`${esc}\\[[0-9;?]*[ -/]*[@-~]`, "g"), "")
    .replace(new RegExp(esc, "g"), "");
}

export function formatArgLines(args: unknown): string[] {
  if (args === undefined) return [];
  if (args !== null && typeof args === "object" && !Array.isArray(args)) {
    return Object.entries(args as Record<string, unknown>).map(([key, value]) => {
      const printed = typeof value === "string" ? value : JSON.stringify(value);
      return stripTerminalControls(`  ${key}: ${printed}`);
    });
  }
  return [stripTerminalControls(`  ${typeof args === "string" ? args : JSON.stringify(args)}`)];
}

export function stringifyCell(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}
