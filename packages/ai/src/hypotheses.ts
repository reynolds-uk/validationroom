import type { AppModel, Contract, Hypothesis, ProbePlugin, Rule } from "@validationroom/core";
import type { PromptCache } from "./cache.js";
import { withPromptCache } from "./cache.js";
import type { ModelClient, Vendor } from "./model.js";
import { isRecord, parseJsonObject, stableJson } from "./util.js";

/** The instructions every vendor gets with the hypotheses prompt. */
export const HYPOTHESES_SYSTEM = `You suggest extra probe cases for a ValidationRoom contract.
A probe case is a JSON object, written as a string, of extra parameters for one rule's probe, for example a different persona, operation, route or target id.
Only suggest cases that map to an existing rule id and to the probe the plugin already runs. Do not invent rules.
Also list any concern that cannot be expressed as a probe case as a short sentence. You never decide an outcome.`;

/** Accepts the case as a JSON string (the schema) or an object (older replies). */
function readCase(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) {
    return value;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["hypotheses", "concerns"],
  properties: {
    hypotheses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["rule", "case"],
        properties: {
          rule: { type: "string" },
          // A string holding a JSON object. Free-form objects with no declared
          // properties are rejected by some providers (Gemini), so the case is
          // passed as text and parsed here.
          case: {
            type: "string",
            description: 'The probe case as a JSON object, e.g. {"persona":"vr_b"}.',
          },
        },
      },
    },
    concerns: { type: "array", items: { type: "string" } },
  },
};

export interface HypothesisProposal {
  vendor: Vendor;
  rule: string;
  case: Record<string, unknown>;
}

export interface ConcernProposal {
  vendor: Vendor;
  concern: string;
  rule?: string;
}

export interface HypothesisValidation {
  hypotheses: Hypothesis[];
  advisories: { id: string; detail: string }[];
  dropped: { vendor: string; rule?: string; reason: string }[];
}

/** What each vendor is sent: the app model and the contract's rules, nothing else. */
export function hypothesesPrompt(contract: Contract, appModel: AppModel): string {
  return JSON.stringify({ app_model: appModel, rules: contract.rules }, null, 2);
}

export async function proposeHypotheses(options: {
  contract: Contract;
  appModel: AppModel;
  clients: ModelClient[];
  cache: PromptCache;
}): Promise<{ hypotheses: HypothesisProposal[]; concerns: ConcernProposal[] }> {
  const prompt = hypothesesPrompt(options.contract, options.appModel);

  const hypotheses: HypothesisProposal[] = [];
  const concerns: ConcernProposal[] = [];

  const results = await Promise.allSettled(
    options.clients.map(async (rawClient) => {
      const client = withPromptCache(rawClient, options.cache);
      const response = await client.generate({
        role: "hypotheses",
        system: HYPOTHESES_SYSTEM,
        prompt,
        schema: SCHEMA,
      });
      return { vendor: rawClient.spec.vendor, body: parseJsonObject(response.text) };
    }),
  );

  for (const result of results) {
    if (result.status !== "fulfilled") {
      continue;
    }
    const { vendor, body } = result.value;
    const rawHypotheses = body?.["hypotheses"];
    if (Array.isArray(rawHypotheses)) {
      for (const item of rawHypotheses) {
        const probeCase = readCase(isRecord(item) ? item["case"] : undefined);
        if (isRecord(item) && typeof item["rule"] === "string" && probeCase !== undefined) {
          hypotheses.push({ vendor, rule: item["rule"], case: probeCase });
        }
      }
    }
    const rawConcerns = body?.["concerns"];
    if (Array.isArray(rawConcerns)) {
      for (const concern of rawConcerns) {
        if (typeof concern === "string" && concern.trim().length > 0) {
          concerns.push({ vendor, concern: concern.trim() });
        }
      }
    }
  }

  return { hypotheses, concerns };
}

function planned(
  plugin: ProbePlugin,
  rule: Rule,
  model: AppModel,
  hypotheses: Hypothesis[],
): string {
  return stableJson(
    plugin.plan(rule, model, hypotheses).map((probeCase) => ({
      id: probeCase.id,
      persona: probeCase.persona,
      params: probeCase.params ?? {},
    })),
  );
}

/**
 * Keeps only the suggested cases that actually change what a plugin plans.
 * Anything that cannot map becomes a concern, and a concern is only advisory
 * when at least two vendors raised the same one.
 */
export function validateHypotheses(options: {
  proposals: HypothesisProposal[];
  concerns: ConcernProposal[];
  contract: Contract;
  model: AppModel;
  plugins: ProbePlugin[];
}): HypothesisValidation {
  const dropped: HypothesisValidation["dropped"] = [];
  const kept = new Map<string, Hypothesis>();
  const unmapped = new Map<string, Set<string>>();
  const raised = new Map<string, { text: string; vendors: Set<string> }>();

  const addUnmapped = (key: string, vendor: string, detail: string): void => {
    const vendors = unmapped.get(key) ?? new Set<string>();
    vendors.add(vendor);
    unmapped.set(key, vendors);
    raised.set(key, { text: detail, vendors });
  };

  for (const proposal of options.proposals) {
    const rule = options.contract.rules.find((candidate) => candidate.id === proposal.rule);
    if (rule === undefined) {
      dropped.push({
        vendor: proposal.vendor,
        rule: proposal.rule,
        reason: "the rule is not in the contract",
      });
      continue;
    }

    const plugins = options.plugins.filter((plugin) => plugin.handles.includes(rule.type));
    if (plugins.length === 0) {
      addUnmapped(
        `rule:${rule.id}`,
        proposal.vendor,
        `No probe plugin handles "${rule.type}", so the extra case for ${rule.id} was advisory only.`,
      );
      continue;
    }

    const hypothesis: Hypothesis = { rule: rule.id, case: proposal.case };
    let mapped = false;
    let reason = "";
    for (const plugin of plugins) {
      try {
        const before = planned(plugin, rule, options.model, []);
        const after = planned(plugin, rule, options.model, [hypothesis]);
        if (before !== after) {
          mapped = true;
          break;
        }
        reason = `Plugin "${plugin.id}" planned the same probes with and without the case.`;
      } catch (error) {
        reason = `Plugin "${plugin.id}" failed to plan it: ${
          error instanceof Error ? error.message : String(error)
        }`;
      }
    }

    if (mapped) {
      kept.set(stableJson({ rule: rule.id, case: proposal.case }), hypothesis);
    } else {
      const key = `case:${rule.id}:${stableJson(proposal.case)}`;
      addUnmapped(
        key,
        proposal.vendor,
        `Extra case for ${rule.id} could not be mapped to a probe: ${stableJson(proposal.case)}. ${reason}`,
      );
      dropped.push({ vendor: proposal.vendor, rule: rule.id, reason });
    }
  }

  for (const concern of options.concerns) {
    const key = `text:${concern.concern.toLowerCase()}`;
    const entry = raised.get(key);
    if (entry === undefined) {
      raised.set(key, { text: concern.concern, vendors: new Set([concern.vendor]) });
    } else {
      entry.vendors.add(concern.vendor);
    }
  }

  const advisories = [...raised.entries()]
    .filter(([, entry]) => entry.vendors.size >= 2)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, entry], index) => ({
      id: `advisory-${index + 1}`,
      detail: `${entry.text} (raised by ${[...entry.vendors].sort().join(", ")})`,
    }));

  return { hypotheses: [...kept.values()], advisories, dropped };
}
