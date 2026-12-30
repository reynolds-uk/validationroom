import { createHash } from "node:crypto";
import type { ProbeContext } from "../context.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract, Rule } from "../types/contract.js";
import type { RuleResult } from "../types/receipt.js";
import { failedObservation } from "./observation.js";
import { TargetRefusedError, restrictContext } from "./permissions.js";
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
  /** Tables the seed step couldn't fill, with the reason. Their rules are not tested. */
  skippedTables?: Record<string, string>;
  /**
   * `app-only` when the app has no Supabase project. A rule that needs one is
   * then `not_applicable`, decided here before any plugin runs.
   */
  mode?: "supabase" | "app-only";
  /**
   * Why the two test users couldn't be signed in through the app's own
   * sign-in, when they couldn't. An ownership rule is then not tested.
   */
  appUsersProblem?: string;
  /** True when signing them in was tried, with an auth: block or with sessions the owner supplied. */
  appUsersTried?: boolean;
}

export const OWNERSHIP_NEEDS_APP_SIGN_IN =
  "An ownership rule is for an app with its own sign-in and no Supabase project. " +
  "On a Supabase app, isolation and route_isolation rules test the same thing.";

export const OWNERSHIP_NEEDS_AUTH_BLOCK =
  "This rule needs two signed-in test users. Add an auth: block to the contract that says how to sign in, or supply two sessions. See https://validationroom.com/docs/own-sign-in";

export const NO_SUPABASE_REASON = "This app has no Supabase project.";

export const ONE_USER_REASON =
  "This app has one user, so there is nobody else's data to reach.";

/** Rules about one user reaching another's data. They have nothing to test in an app with one user. */
export function ruleIsAboutOtherUsers(rule: Rule): boolean {
  return (
    rule.type === "isolation" ||
    rule.type === "team_isolation" ||
    rule.type === "route_isolation" ||
    rule.type === "ownership"
  );
}

/**
 * True when a rule can only be tested against a Supabase project: the rule
 * types that read tables, views and buckets, and a check or journey with a
 * `supabase:` request.
 */
export function ruleNeedsSupabase(rule: Rule): boolean {
  switch (rule.type) {
    case "isolation":
    case "team_isolation":
    case "role_access":
    case "private":
    case "storage_private":
    case "protected_columns":
    case "route_isolation":
      return true;
    case "check":
      return /(^|\s)supabase:/.test(rule.request);
    case "journey":
      return rule.steps.some((step) => /(^|\s)supabase:/.test(step.request));
    default:
      return false;
  }
}

/** The tables a rule tests. Storage rules test storage.objects. */
export function tablesOf(rule: Rule): string[] {
  if (
    rule.type === "isolation" ||
    rule.type === "team_isolation" ||
    rule.type === "role_access" ||
    rule.type === "route_isolation" ||
    rule.type === "protected_columns"
  ) {
    return [rule.table];
  }
  if (rule.type === "check" || rule.type === "journey") {
    return rule.table === undefined ? [] : [rule.table];
  }
  if (rule.type === "private") {
    return [...rule.tables];
  }
  if (rule.type === "storage_private") {
    return ["storage.objects"];
  }
  return [];
}

/** The tables that need test rows before a rule can be tested. */
function tablesNeeded(rule: Rule): string[] {
  return rule.type === "team_isolation" ? [rule.table, rule.members] : tablesOf(rule);
}

interface Judged {
  plugin: ProbePlugin;
  judgement: RuleJudgement;
  /** Evidence id per probe case id, for this rule and plugin only. */
  evidence: ReadonlyMap<string, string>;
}

const PLUGIN_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const PLUGIN_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const TARGETS = new Set([
  "supabase-rest",
  "supabase-storage",
  "app-http",
  "public-tls",
  "app-files",
]);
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

  if (judgement.evidence_case !== undefined && !evidenceIds.has(judgement.evidence_case)) {
    return {
      outcome: "not_tested",
      reason: `The judge cited evidence "${judgement.evidence_case}", which no probe case produced.`,
    };
  }

  // An errored probe cannot support a pass. A plugin that ignores the error
  // would otherwise silently skip part of the rule.
  if (judgement.outcome === "not_reproduced") {
    const failed = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (failed !== undefined) {
      return {
        outcome: "not_tested",
        reason: `${failed.case}: ${failed.error ?? "no response"}`,
      };
    }
  }

  return judgement;
}

function combine(rule: Rule, judgements: Judged[]): RuleResult {
  const failing = judgements.find(({ judgement }) => judgement.outcome === "proven_fail");
  if (failing !== undefined) {
    const { judgement } = failing;
    const evidence =
      judgement.evidence_case === undefined
        ? undefined
        : failing.evidence.get(judgement.evidence_case);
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
      ...(untested.judgement.detail === undefined ? {} : { detail: untested.judgement.detail }),
      ...(untested.judgement.reason === undefined ? {} : { reason: untested.judgement.reason }),
    };
  }

  // Keep a plugin's summary of what held, when it gives one (the tls rule does).
  const held = judgements.find(
    ({ judgement }) => judgement.outcome === "not_reproduced" && judgement.detail !== undefined,
  );
  return {
    rule: rule.id,
    outcome: "not_reproduced",
    ...(held?.judgement.detail === undefined ? {} : { detail: held.judgement.detail }),
  };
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
  let nextEvidence = 1;
  let casesPlanned = 0;
  let casesRun = 0;

  for (const rule of options.contract.rules) {
    if (options.contract.app.users === "one" && ruleIsAboutOtherUsers(rule)) {
      results.push({ rule: rule.id, outcome: "not_applicable", reason: ONE_USER_REASON });
      continue;
    }

    if (options.mode === "app-only" && ruleNeedsSupabase(rule)) {
      results.push({ rule: rule.id, outcome: "not_applicable", reason: NO_SUPABASE_REASON });
      continue;
    }

    if (rule.type === "ownership") {
      if (options.mode !== "app-only") {
        results.push({ rule: rule.id, outcome: "not_applicable", reason: OWNERSHIP_NEEDS_APP_SIGN_IN });
        continue;
      }
      const problem =
        options.contract.auth === undefined && options.appUsersTried !== true
          ? OWNERSHIP_NEEDS_AUTH_BLOCK
          : options.appUsersProblem;
      if (problem !== undefined) {
        results.push(notTested(rule, problem));
        continue;
      }
    }

    if (rule.type === "route_auth" && rule.routes.length === 0) {
      results.push({
        rule: rule.id,
        outcome: "not_applicable",
        reason: "Every route in this rule is listed as public in the routes: block.",
      });
      continue;
    }

    const unseeded = tablesNeeded(rule).find((table) => options.skippedTables?.[table] !== undefined);
    if (unseeded !== undefined) {
      results.push(
        notTested(
          rule,
          `Couldn't create test rows in ${unseeded}: ${options.skippedTables?.[unseeded] ?? ""}`,
        ),
      );
      continue;
    }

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
          evidence: new Map(),
        });
        continue;
      }

      const invalid = validateCases(plugin, rule, cases);
      if (invalid !== undefined) {
        judgements.push({
          plugin,
          judgement: { outcome: "not_tested", reason: invalid },
          evidence: new Map(),
        });
        continue;
      }

      // With no Supabase project there are no test users, only the anonymous
      // caller. A case for a test user would error, and an errored case stops a
      // rule from counting as held, so those cases aren't run when an anonymous
      // one is. A rule that only has test-user cases still runs and says why it
      // couldn't be tested.
      if (options.mode === "app-only") {
        const anonymous = cases.filter((probeCase) => probeCase.persona === "anon");
        if (anonymous.length > 0) {
          cases = anonymous;
        }
      }

      if (cases.length === 0) {
        judgements.push({
          plugin,
          judgement: {
            outcome: "not_tested",
            reason: `Plugin "${plugin.id}" produced no probe cases for this rule.`,
          },
          evidence: new Map(),
        });
        continue;
      }

      casesPlanned += cases.length;
      const context = restrictContext(options.context, plugin.permissions, plugin.id);
      const observations: ProbeObservation[] = [];
      const ruleEvidence = new Map<string, string>();
      let scopeRefused = false;

      for (const probeCase of cases) {
        let observation: ProbeObservation;
        try {
          observation = await plugin.run(probeCase, context);
          if (observation.case !== probeCase.id || observation.persona !== probeCase.persona) {
            observation = {
              ...observation,
              case: probeCase.id,
              persona: probeCase.persona,
            };
          }
          casesRun += 1;
        } catch (error) {
          if (error instanceof TargetRefusedError) {
            scopeRefused = true;
          }
          observation = failedObservation(
            probeCase,
            "run",
            probeCase.description,
            errorMessage(error),
          );
        }

        observations.push(observation);

        const id = `ev_${nextEvidence}`;
        nextEvidence += 1;
        evidence.push(toEvidence(id, plugin.id, rule.id, observation));
        ruleEvidence.set(probeCase.id, id);
      }

      if (scopeRefused) {
        judgements.push({
          plugin,
          judgement: {
            outcome: "not_tested",
            reason: `Plugin "${plugin.id}" called a target it did not declare, so its result is untrusted.`,
          },
          evidence: ruleEvidence,
        });
        continue;
      }

      judgements.push({
        plugin,
        judgement: readJudgement(plugin, rule, observations, ruleEvidence),
        evidence: ruleEvidence,
      });
    }

    results.push(combine(rule, judgements));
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
