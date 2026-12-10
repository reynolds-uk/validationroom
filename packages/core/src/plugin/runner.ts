import { createHash } from "node:crypto";
import { ScopeError, type ProbeContext } from "../context.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract, Rule } from "../types/contract.js";
import type { RuleResult } from "../types/receipt.js";
import { failedObservation } from "./observation.js";
import { restrictContext } from "./permissions.js";
import { toEvidence } from "./redact.js";
import type {
  EvidenceEntry,
  Hypothesis,
  ProbeCase,
  ProbeObservation,
  ProbeOutcome,
  ProbePlugin,
  ProbeRunResult,
  RuleJudgement,
} from "./types.js";

export interface RunProbesOptions {
  contract: Contract;
  model: AppModel;
  context: ProbeContext;
  plugins: ProbePlugin[];
  hypotheses?: Hypothesis[];
}

interface Judged {
  plugin: ProbePlugin;
  judgement: RuleJudgement;
}

const PLUGIN_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const PLUGIN_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const TARGETS = new Set(["supabase-rest", "supabase-storage", "app-http"]);
const PROBE_OUTCOMES = new Set<ProbeOutcome>([
  "proven_fail",
  "not_reproduced",
  "not_tested",
  "not_applicable",
]);

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${stableJson(child)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** A stable digest of the manifest fields a run relies on. */
export function manifestDigest(plugin: ProbePlugin): string {
  const manifest = {
    id: plugin.id,
    version: plugin.version,
    handles: plugin.handles,
    permissions: plugin.permissions,
  };
  return `sha256:${createHash("sha256").update(stableJson(manifest)).digest("hex")}`;
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 300 ? `${message.slice(0, 297)}...` : message;
}

function evidenceKey(plugin: ProbePlugin, caseId: string): string {
  return `${plugin.id}\u0000${caseId}`;
}

function validatePlugins(plugins: ProbePlugin[]): void {
  const seen = new Set<string>();

  for (const plugin of plugins) {
    if (!PLUGIN_ID.test(plugin.id)) {
      throw new Error(`Plugin id "${plugin.id}" is not in "namespace/name" form.`);
    }
    if (!PLUGIN_VERSION.test(plugin.version)) {
      throw new Error(`Plugin "${plugin.id}" has a version that is not x.y.z.`);
    }
    if (plugin.handles.length === 0) {
      throw new Error(`Plugin "${plugin.id}" handles no rule types.`);
    }
    for (const target of plugin.permissions.targets) {
      if (!TARGETS.has(target)) {
        throw new Error(`Plugin "${plugin.id}" declares an unknown target "${target}".`);
      }
    }
    if (plugin.permissions.needsServiceRole) {
      throw new Error(
        `Plugin "${plugin.id}" asks for the service role. Probe plugins never receive it; seeding uses it separately.`,
      );
    }
    if (seen.has(plugin.id)) {
      throw new Error(`Plugin id "${plugin.id}" is registered twice.`);
    }
    seen.add(plugin.id);
  }
}

function notTested(rule: Rule, reason: string): RuleResult {
  return { rule: rule.id, outcome: "not_tested", reason };
}

function readJudgement(
  plugin: ProbePlugin,
  rule: Rule,
  observations: ProbeObservation[],
  evidenceIds: ReadonlyMap<string, string>,
): RuleJudgement {
  let judgement: RuleJudgement;
  try {
    judgement = plugin.judge(rule, observations);
  } catch (error) {
    return { outcome: "not_tested", reason: `The judge failed: ${errorMessage(error)}` };
  }

  if (!PROBE_OUTCOMES.has(judgement.outcome)) {
    return {
      outcome: "not_tested",
      reason: `The judge returned "${judgement.outcome}", which a probe plugin may not produce.`,
    };
  }

  if (
    judgement.evidence_case !== undefined &&
    !evidenceIds.has(evidenceKey(plugin, judgement.evidence_case))
  ) {
    return {
      outcome: "not_tested",
      reason: `The judge cited evidence "${judgement.evidence_case}", which no probe case produced.`,
    };
  }

  return judgement;
}

function combine(
  rule: Rule,
  judgements: Judged[],
  evidenceIds: ReadonlyMap<string, string>,
): RuleResult {
  const failing = judgements.find(({ judgement }) => judgement.outcome === "proven_fail");
  if (failing !== undefined) {
    const { judgement, plugin } = failing;
    const evidence =
      judgement.evidence_case === undefined
        ? undefined
        : evidenceIds.get(evidenceKey(plugin, judgement.evidence_case));
    return {
      rule: rule.id,
      outcome: "proven_fail",
      ...(judgement.detail === undefined ? {} : { detail: judgement.detail }),
      ...(judgement.reason === undefined ? {} : { reason: judgement.reason }),
      ...(evidence === undefined ? {} : { evidence }),
    };
  }

  if (judgements.every(({ judgement }) => judgement.outcome === "not_applicable")) {
    const first = judgements[0]?.judgement;
    return {
      rule: rule.id,
      outcome: "not_applicable",
      ...(first?.detail === undefined ? {} : { detail: first.detail }),
      ...(first?.reason === undefined ? {} : { reason: first.reason }),
    };
  }

  const untested = judgements.find(({ judgement }) => judgement.outcome === "not_tested");
  if (untested !== undefined) {
    return {
      rule: rule.id,
      outcome: "not_tested",
      ...(untested.judgement.detail === undefined
        ? {}
        : { detail: untested.judgement.detail }),
      ...(untested.judgement.reason === undefined ? {} : { reason: untested.judgement.reason }),
    };
  }

  return { rule: rule.id, outcome: "not_reproduced" };
}

function validateCases(plugin: ProbePlugin, rule: Rule, cases: ProbeCase[]): string | undefined {
  const seen = new Set<string>();

  for (const probeCase of cases) {
    if (typeof probeCase.id !== "string" || probeCase.id.length === 0) {
      return `Plugin "${plugin.id}" planned a probe case with no id.`;
    }
    if (seen.has(probeCase.id)) {
      return `Plugin "${plugin.id}" planned the probe case id "${probeCase.id}" twice.`;
    }
    if (probeCase.rule !== rule.id) {
      return `Plugin "${plugin.id}" planned case "${probeCase.id}" for rule "${probeCase.rule}", not "${rule.id}".`;
    }
    seen.add(probeCase.id);
  }

  return undefined;
}

/**
 * Runs every rule through the plugins that handle its type. A rule always ends
 * with one outcome, and a plugin that crashes, skips or overreaches produces
 * `not_tested`, never a pass.
 */
export async function runProbes(options: RunProbesOptions): Promise<ProbeRunResult> {
  validatePlugins(options.plugins);

  const evidence: EvidenceEntry[] = [];
  const results: RuleResult[] = [];
  const evidenceIds = new Map<string, string>();
  let nextEvidence = 1;
  let casesPlanned = 0;
  let casesRun = 0;

  for (const rule of options.contract.rules) {
    const handlers = options.plugins.filter((plugin) => plugin.handles.includes(rule.type));
    if (handlers.length === 0) {
      results.push(notTested(rule, `No probe plugin handles the "${rule.type}" rule type.`));
      continue;
    }

    const judgements: Judged[] = [];

    for (const plugin of handlers) {
      let cases: ProbeCase[];
      try {
        cases = plugin.plan(rule, options.model, options.hypotheses ?? []);
      } catch (error) {
        judgements.push({
          plugin,
          judgement: {
            outcome: "not_tested",
            reason: `Plugin "${plugin.id}" could not plan probes: ${errorMessage(error)}`,
          },
        });
        continue;
      }

      const invalid = validateCases(plugin, rule, cases);
      if (invalid !== undefined) {
        judgements.push({ plugin, judgement: { outcome: "not_tested", reason: invalid } });
        continue;
      }

      if (cases.length === 0) {
        judgements.push({
          plugin,
          judgement: {
            outcome: "not_tested",
            reason: `Plugin "${plugin.id}" produced no probe cases for this rule.`,
          },
        });
        continue;
      }

      casesPlanned += cases.length;
      const context = restrictContext(options.context, plugin.permissions, plugin.id);
      const observations: ProbeObservation[] = [];
      let scopeRefused = false;

      for (const probeCase of cases) {
        let observation: ProbeObservation;
        try {
          observation = await plugin.run(probeCase, context);
          if (observation.case !== probeCase.id) {
            observation = { ...observation, case: probeCase.id };
          }
          casesRun += 1;
        } catch (error) {
          if (error instanceof ScopeError) {
            scopeRefused = true;
          }
          observation = failedObservation(
            probeCase,
            probeCase.id,
            probeCase.id,
            errorMessage(error),
          );
        }

        observations.push(observation);

        const id = `ev_${nextEvidence}`;
        nextEvidence += 1;
        evidence.push(toEvidence(id, plugin.id, rule.id, observation));
        evidenceIds.set(evidenceKey(plugin, probeCase.id), id);
      }

      if (scopeRefused) {
        judgements.push({
          plugin,
          judgement: {
            outcome: "not_tested",
            reason: `Plugin "${plugin.id}" called a target it did not declare, so its result is untrusted.`,
          },
        });
        continue;
      }

      judgements.push({
        plugin,
        judgement: readJudgement(plugin, rule, observations, evidenceIds),
      });
    }

    results.push(combine(rule, judgements, evidenceIds));
  }

  return {
    results,
    evidence,
    plugins: options.plugins.map((plugin) => ({
      id: plugin.id,
      version: plugin.version,
      digest: manifestDigest(plugin),
    })),
    cases_planned: casesPlanned,
    cases_run: casesRun,
  };
}
