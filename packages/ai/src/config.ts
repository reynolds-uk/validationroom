import type { ModelRole, Vendor } from "./model.js";
import { GATEWAY_VENDORS, VENDORS } from "./model.js";

/**
 * Default models. They are the cheapest model we know of for each vendor at
 * the time of writing; override them with VR_MODEL_<VENDOR> when a vendor
 * changes its line-up. Prices live in cost.ts.
 */
export const DEFAULT_MODELS: Record<Vendor, string> = {
  anthropic: "claude-haiku-4-5",
  openai: "gpt-5-mini",
  google: "gemini-3.5-flash-lite",
  // Free routes. Free line-ups change often: override with VR_MODEL_OPENROUTER
  // or VR_MODEL_OPENCODE when these stop answering.
  openrouter: "openrouter/free",
  opencode: "deepseek-v4-flash-free",
};

export interface AiConfig {
  /** Vercel AI Gateway key. One key covers every vendor. */
  gatewayApiKey?: string;
  /** Direct provider keys, used when there is no gateway key. */
  vendorKeys: Partial<Record<Vendor, string>>;
  models: Record<Vendor, string>;
  /** The vendor that writes the explanation. Defaults to the first configured. */
  explainVendor: Vendor;
  /** Vendors that have a key (directly, or all of them through the gateway). */
  vendors: Vendor[];
}

export interface EnvLike {
  [key: string]: string | undefined;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.length > 0 ? value : undefined;
}

function modelOverride(env: EnvLike, vendor: Vendor): string | undefined {
  return nonEmpty(env[`VR_MODEL_${vendor.toUpperCase()}`]);
}

function vendorKey(env: EnvLike, vendor: Vendor): string | undefined {
  switch (vendor) {
    case "anthropic":
      return nonEmpty(env["ANTHROPIC_API_KEY"]);
    case "openai":
      return nonEmpty(env["OPENAI_API_KEY"]);
    case "google":
      return nonEmpty(env["GOOGLE_GENERATIVE_AI_API_KEY"]) ?? nonEmpty(env["GOOGLE_API_KEY"]);
    case "openrouter":
      return nonEmpty(env["OPENROUTER_API_KEY"]);
    case "opencode":
      return nonEmpty(env["OPENCODE_API_KEY"]);
  }
}

/** Reads keys and model choices from the environment. No key is ever logged. */
export function readAiConfig(env: EnvLike): AiConfig {
  const gatewayApiKey = nonEmpty(env["AI_GATEWAY_API_KEY"]);
  const vendorKeys: Partial<Record<Vendor, string>> = {};
  const models = { ...DEFAULT_MODELS };

  for (const vendor of VENDORS) {
    const key = vendorKey(env, vendor);
    if (key !== undefined) {
      vendorKeys[vendor] = key;
    }
    const override = modelOverride(env, vendor);
    if (override !== undefined) {
      models[vendor] = override;
    }
  }

  // The gateway covers the three big vendors; free providers need their own key.
  const vendors = VENDORS.filter(
    (v) =>
      vendorKeys[v] !== undefined || (gatewayApiKey !== undefined && GATEWAY_VENDORS.includes(v)),
  );
  const explainOverride = nonEmpty(env["VR_EXPLAIN_VENDOR"]) as Vendor | undefined;
  const explainVendor =
    explainOverride !== undefined && vendors.includes(explainOverride)
      ? explainOverride
      : (vendors[0] ?? "anthropic");

  return {
    ...(gatewayApiKey === undefined ? {} : { gatewayApiKey }),
    vendorKeys,
    models,
    explainVendor,
    vendors,
  };
}

export interface ModelRoleSpec {
  vendor: Vendor;
  model: string;
  roles: ModelRole[];
}

/** Every configured vendor proposes rules and hypotheses; one writes the explain step. */
export function modelRoles(config: AiConfig): ModelRoleSpec[] {
  return config.vendors.map((vendor) => ({
    vendor,
    model: config.models[vendor],
    roles:
      vendor === config.explainVendor
        ? (["rules", "hypotheses", "explain"] as ModelRole[])
        : (["rules", "hypotheses"] as ModelRole[]),
  }));
}
