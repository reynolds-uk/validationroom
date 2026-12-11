/** What a model is being asked to do. The receipt records these roles. */
export type ModelRole = "rules" | "hypotheses" | "explain";

export type Vendor = "anthropic" | "openai" | "google" | "openrouter" | "opencode";

export const VENDORS: Vendor[] = ["anthropic", "openai", "google", "openrouter", "opencode"];

/** The vendors the Vercel AI Gateway reaches with one key. */
export const GATEWAY_VENDORS: Vendor[] = ["anthropic", "openai", "google"];

/**
 * Providers that serve other labs' models, often free, through an
 * OpenAI-compatible API. Their models are named by the lab that made them.
 */
export const OPENAI_COMPATIBLE: Partial<Record<Vendor, { baseURL: string; label: string }>> = {
  openrouter: { baseURL: "https://openrouter.ai/api/v1", label: "OpenRouter" },
  opencode: { baseURL: "https://opencode.ai/zen/v1", label: "OpenCode Zen" },
};

export interface ModelSpec {
  vendor: Vendor;
  model: string;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  /** When set, the answer must be a JSON object matching this schema. */
  schema?: Record<string, unknown>;
}

export interface ModelResponse {
  text: string;
  usage: ModelUsage;
}

/**
 * The only way model output enters the pipeline. Everything above this
 * interface is deterministic: a model can propose rules, cases or prose, but
 * nothing it returns is ever read as a rule outcome.
 */
export interface ModelClient {
  readonly spec: ModelSpec;
  generate(request: ModelRequest): Promise<ModelResponse>;
}
