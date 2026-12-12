import type { RuleResult } from "@validationroom/core/types";
import type { PromptCache } from "./cache.js";
import { withPromptCache } from "./cache.js";
import type { ModelClient } from "./model.js";
import { parseJsonObject } from "./util.js";

/** The instructions the explaining model gets. */
export const EXPLAIN_SYSTEM = `You explain a finished ValidationRoom run. You never decide or change an outcome: the outcomes were produced by deterministic probes and are final.
Write a short plain-English summary and one fix prompt for each rule whose outcome is proven_fail. The fix prompt is addressed to the developer or coding agent that will fix the app.
Use only the results you are given. Do not mention response bodies, secrets or test data. No "secure", "safe" or "certified" wording.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "fixes"],
  properties: {
    summary: { type: "string" },
    fixes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["rule", "prompt"],
        properties: {
          rule: { type: "string" },
          prompt: { type: "string" },
        },
      },
    },
  },
};

export interface Explanation {
  summary: string;
  fixes: { rule: string; prompt: string }[];
}

/** What the explaining model is sent: the judged results, never evidence bodies. */
export function explainPrompt(appName: string, results: RuleResult[]): string {
  return JSON.stringify(
    {
      app: appName,
      results: results.map((result) => ({
        rule: result.rule,
        outcome: result.outcome,
        detail: result.detail,
        reason: result.reason,
      })),
    },
    null,
    2,
  );
}

/**
 * One cheap model writes the summary and the fix prompts. It only sees the
 * judged results, never evidence bodies, and its output is prose: it cannot
 * change a result.
 */
export async function explainResults(options: {
  appName: string;
  results: RuleResult[];
  client: ModelClient;
  cache: PromptCache;
}): Promise<Explanation> {
  const prompt = explainPrompt(options.appName, options.results);

  const client = withPromptCache(options.client, options.cache);
  const response = await client.generate({
    role: "explain",
    system: EXPLAIN_SYSTEM,
    prompt,
    schema: SCHEMA,
  });
  const body = parseJsonObject(response.text);
  const summary = typeof body?.["summary"] === "string" ? body["summary"] : "";
  const failed = new Set(
    options.results
      .filter((result) => result.outcome === "proven_fail")
      .map((result) => result.rule),
  );
  const rawFixes = body?.["fixes"];
  const fixes: Explanation["fixes"] = [];
  if (Array.isArray(rawFixes)) {
    for (const item of rawFixes) {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as Record<string, unknown>)["rule"] === "string" &&
        typeof (item as Record<string, unknown>)["prompt"] === "string"
      ) {
        const rule = (item as Record<string, unknown>)["rule"] as string;
        if (failed.has(rule)) {
          fixes.push({ rule, prompt: (item as Record<string, unknown>)["prompt"] as string });
        }
      }
    }
  }

  return { summary, fixes };
}

/** Appends the explanation to a report, after the evidence. */
export function renderExplanation(explanation: Explanation): string {
  if (explanation.summary.length === 0 && explanation.fixes.length === 0) {
    return "";
  }

  const lines: string[] = ["## Explanation", ""];
  if (explanation.summary.length > 0) {
    lines.push(explanation.summary, "");
  }
  for (const fix of explanation.fixes) {
    lines.push(`### Fix prompt: ${fix.rule}`, "", fix.prompt, "");
  }
  return lines.join("\n");
}
