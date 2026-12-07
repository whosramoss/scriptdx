import type { AgentOwnOptions, AgentPricing, AgentSessionOptions, ModelRate } from "./types.js";

/** Package estimates. The host replaces a row by passing `pricing`. */
export const modelRates: readonly ModelRate[] = [
  { id: "gpt-4o", currency: "USD", inputPerMillion: 2.5, outputPerMillion: 10 },
  { id: "gpt-4o-mini", currency: "USD", inputPerMillion: 0.15, outputPerMillion: 0.6 },
  { id: "claude-sonnet", currency: "USD", inputPerMillion: 3, outputPerMillion: 15 },
  { id: "claude-haiku", currency: "USD", inputPerMillion: 1, outputPerMillion: 5 },
  { id: "gemini-2.0-flash", currency: "USD", inputPerMillion: 0.1, outputPerMillion: 0.4 },
  { id: "llama3.1", currency: "USD", inputPerMillion: 0, outputPerMillion: 0 },
];

const ratesById = new Map(modelRates.map((rate) => [rate.id, rate]));

/** Exact match on `id`. Unknown ids, prefixes, and tags return `undefined`. */
export function lookupModelRate(model: string): ModelRate | undefined {
  return ratesById.get(model);
}

function rateToPricing(rate: ModelRate): AgentPricing {
  return {
    currency: rate.currency,
    inputPerMillion: rate.inputPerMillion,
    outputPerMillion: rate.outputPerMillion,
  };
}

function pricingForModel(model: string | undefined): AgentPricing | undefined {
  if (model === undefined) return undefined;
  const rate = lookupModelRate(model);
  return rate === undefined ? undefined : rateToPricing(rate);
}

/**
 * Agent pricing, then session pricing, then the agent's model, then the session model.
 * A pricing object replaces the table. An unknown model id does not fall through to another id.
 */
export function resolveAgentPricing(
  session: Pick<AgentSessionOptions, "model" | "pricing">,
  own?: AgentOwnOptions,
): AgentPricing | undefined {
  if (own?.pricing !== undefined) return own.pricing;
  if (session.pricing !== undefined) return session.pricing;
  if (own?.model !== undefined) return pricingForModel(own.model);
  return pricingForModel(session.model);
}
