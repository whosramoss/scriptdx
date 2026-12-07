import type { AgentCheck, AgentScore } from "./types.js";

/** Score `output` with local checks. Case-sensitive. Does not fetch or read a session. */
export function evaluate(output: string, checks: AgentCheck[]): AgentScore[] {
  return checks.map((check) => scoreCheck(output, check));
}

function scoreCheck(output: string, check: AgentCheck): AgentScore {
  const name = check.name ?? check.kind;
  if (check.kind === "includes") {
    return output.includes(check.text) ? hit(name, check.kind) : miss(name, check.kind, check.text);
  }
  if (check.kind === "excludes") {
    return output.includes(check.text) ? miss(name, check.kind, check.text) : hit(name, check.kind);
  }
  if (check.kind === "json") return scoreJson(output, name, check.schema.fields);
  return scoreTokens(name, check.limit, check.usage.input + check.usage.output);
}

function scoreJson(
  output: string,
  name: string,
  fields: ReadonlyArray<{ name: string; required?: boolean }>,
): AgentScore {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output) as unknown;
  } catch {
    return miss(name, "json", "invalid json");
  }
  if (!isObject(parsed)) return miss(name, "json", "invalid json");
  const required = fields.filter((field) => field.required === true);
  if (required.length === 0) return hit(name, "json");
  const missing = required.filter((field) => !Object.hasOwn(parsed, field.name)).map((field) => field.name);
  const value = (required.length - missing.length) / required.length;
  return missing.length === 0 ? hit(name, "json") : { name, kind: "json", value, detail: missing.join(", ") };
}

function scoreTokens(name: string, limit: number, total: number): AgentScore {
  if (total <= limit) return hit(name, "maxTokens");
  return { name, kind: "maxTokens", value: limit / total, detail: `${String(total)}/${String(limit)}` };
}

function hit(name: string, kind: AgentScore["kind"]): AgentScore {
  return { name, kind, value: 1 };
}

function miss(name: string, kind: AgentScore["kind"], detail: string): AgentScore {
  return { name, kind, value: 0, detail };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
