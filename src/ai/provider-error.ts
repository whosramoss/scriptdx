/** Failure from a model provider. `message` never includes the API key or auth headers. */
export class AgentProviderError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AgentProviderError";
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Drop the key and auth header names before the error reaches the host. */
export function scrubProviderError(error: unknown, apiKey: string | undefined): AgentProviderError {
  if (error instanceof AgentProviderError) return error;
  if (isAbortError(error)) return new AgentProviderError("aborted");
  const raw = error instanceof Error ? error.message : "Provider request failed.";
  return new AgentProviderError(scrubProviderMessage(raw, apiKey));
}

export function scrubProviderMessage(message: string, apiKey: string | undefined): string {
  const secret = apiKey?.trim();
  const text = secret !== undefined && secret.length > 0 ? message.split(secret).join("") : message;
  if (/authorization|x-api-key/i.test(text)) return "Provider request failed.";
  return text.trim().length > 0 ? text : "Provider request failed.";
}
