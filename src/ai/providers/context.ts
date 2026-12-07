/** Transport data for one provider call. The key stays here, never in an error message. */
export type ProviderContext = {
  model: string;
  apiKey?: string;
  baseUrl: string;
  fetchImpl: typeof fetch;
};
