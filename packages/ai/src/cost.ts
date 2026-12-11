import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ModelClient, ModelRole, ModelUsage, Vendor } from "./model.js";
import { isRecord } from "./util.js";

/**
 * Indicative prices in US dollars per million tokens. They only feed the cost
 * log; they never affect a result. Update them when a vendor changes its
 * prices.
 */
export const PRICES: Record<Vendor, { input: number; output: number }> = {
  anthropic: { input: 0.25, output: 1.25 },
  openai: { input: 0.25, output: 2 },
  google: { input: 0.3, output: 2.5 },
  // Free models cost nothing; a paid model picked through these routes is
  // under-counted, which only affects the cost log.
  openrouter: { input: 0, output: 0 },
  opencode: { input: 0, output: 0 },
};

export interface CostEntry {
  at: string;
  role: ModelRole;
  vendor: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface CostLog {
  entries: CostEntry[];
  total_usd: number;
}

export function estimateCost(vendor: Vendor, usage: ModelUsage): number {
  const price = PRICES[vendor];
  const dollars =
    (usage.inputTokens / 1_000_000) * price.input + (usage.outputTokens / 1_000_000) * price.output;
  return Math.round(dollars * 1_000_000) / 1_000_000;
}

export function readCostLog(path: string): CostLog {
  let source: string;
  try {
    source = readFileSync(path, "utf-8");
  } catch {
    return { entries: [], total_usd: 0 };
  }

  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return { entries: [], total_usd: 0 };
  }

  const entries: CostEntry[] = [];
  if (isRecord(value) && Array.isArray(value["entries"])) {
    for (const item of value["entries"]) {
      if (
        isRecord(item) &&
        typeof item["at"] === "string" &&
        typeof item["role"] === "string" &&
        typeof item["vendor"] === "string" &&
        typeof item["model"] === "string" &&
        typeof item["input_tokens"] === "number" &&
        typeof item["output_tokens"] === "number" &&
        typeof item["cost_usd"] === "number"
      ) {
        entries.push({
          at: item["at"],
          role: item["role"] as ModelRole,
          vendor: item["vendor"],
          model: item["model"],
          input_tokens: item["input_tokens"],
          output_tokens: item["output_tokens"],
          cost_usd: item["cost_usd"],
        });
      }
    }
  }

  const total = entries.reduce((sum, entry) => sum + entry.cost_usd, 0);
  return { entries, total_usd: Math.round(total * 1_000_000) / 1_000_000 };
}

export function appendCost(path: string, entry: CostEntry): CostLog {
  const log = readCostLog(path);
  log.entries.push(entry);
  log.total_usd = Math.round((log.total_usd + entry.cost_usd) * 1_000_000) / 1_000_000;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(log, null, 2)}\n`, "utf-8");
  return log;
}

/** Wraps a client so every call is appended to the cost log. */
export function withCostLog(
  client: ModelClient,
  path: string,
  now: () => Date = () => new Date(),
): ModelClient {
  return {
    spec: client.spec,
    async generate(request) {
      const response = await client.generate(request);
      appendCost(path, {
        at: now().toISOString(),
        role: request.role,
        vendor: client.spec.vendor,
        model: client.spec.model,
        input_tokens: response.usage.inputTokens,
        output_tokens: response.usage.outputTokens,
        cost_usd: estimateCost(client.spec.vendor, response.usage),
      });
      return response;
    },
  };
}
