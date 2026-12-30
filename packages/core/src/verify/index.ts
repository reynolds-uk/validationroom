import { hostOf } from "../tls.js";
import type { ProbeContext } from "../context.js";
import { createProbeContext } from "../context.js";
import { discoverApp, discoverAppFromSource, serialiseAppModel } from "../discover/index.js";
import type { AdvisoryContext, AdvisoryPlugin } from "../plugin/advisory.js";
import { runAdvisories } from "../plugin/advisory.js";
import { createReadOnlyQuery } from "../plugin/query.js";
import type { Hypothesis, ProbePlugin, ProbeRunResult } from "../plugin/types.js";
import { applyRouteLists } from "../contract-routes.js";
import { signInAppUsers, type SuppliedUser } from "../app-auth.js";
import { runProbes, tablesOf } from "../plugin/runner.js";
import { newRunId, withSeededApp, type SeedResult } from "../seed/index.js";
import { createRowRepair } from "../seed/repair.js";
import { diagnoseSignUp, explainSignUpFailure } from "../seed/signup.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract } from "../types/contract.js";
import type { Receipt } from "../types/receipt.js";
import { buildReceipt } from "./receipt.js";
import { renderReport, type LocalCopyNote } from "./report.js";

export interface VerifyOptions {
  /** The Next `app/` directory, or the project folder that contains it. */
  appDir: string;
  /** A model the caller already discovered, so it is not discovered twice. */
  model?: AppModel;
  contractPath: string;
  contract: Contract;
  /** The contract file's text, hashed into the receipt. */
  contractSource: string;
  /**
   * The four Supabase settings go together. With none of them the app has no
   * Supabase project: database discovery, seeding and teardown are skipped,
   * and rules that need a database are `not_applicable`.
   */
  supabaseUrl?: string;
  anonKey?: string;
  serviceKey?: string;
  dbUrl?: string;
  appUrl: string;
  /** Two test users, or their sessions, the owner supplied for an app with its own sign-in. */
  appUsers?: readonly [SuppliedUser, SuppliedUser];
  /** See ProbeContextOptions.appBlocked: no request goes to the app, and why. */
  appBlocked?: string;
  plugins: ProbePlugin[];
  runId?: string;
  /** For tests; defaults to now. */
  startedAt?: Date;
  repo?: string;
  commit?: string;
  /** `ci` when the run is inside GitHub Actions. Defaults to `local`. */
  target?: "local" | "ci";
  /** The runner named in the receipt. Defaults to `local`. */
  runner?: string;
  /** Defaults to `local-unsigned`. Signing sets `sigstore`. */
  attestation?: "local-unsigned" | "sigstore";
  /** Extra probe cases from the AI step. They cannot change a judgement. */
  hypotheses?: Hypothesis[];
  /** Advisory items from the AI step. */
  advisories?: { rule: string; detail: string }[];
  /** Advisory plugins, e.g. splinter. They can only add advisory notes. */
  advisoryPlugins?: AdvisoryPlugin[];
  /** For tests; defaults to a read-only query over `dbUrl`. */
  advisoryContext?: AdvisoryContext;
  /** The independence block from the AI step. */
  independence?: Receipt["independence"];
  /** Model-written prose for the report. It never changes a result. */
  explanation?: string;
  fixPrompts?: { rule: string; prompt: string }[];
  /** How the local database was built, when `validationroom start` worked round its migrations. */
  localCopy?: LocalCopyNote;
  fetchImpl?: typeof fetch;
  /**
   * For a receipt that will go to the public log: a proven_fail keeps its rule
   * and outcome, but its detail (which request got through) is replaced by a
   * note. The report keeps the full detail for the app's owner.
   */
  withholdFailureDetails?: boolean;
}

export const WITHHELD_DETAIL =
  "Details withheld from the public record. The app's owner has them in the run's report.";

/** The receipt with each proven_fail's detail replaced, for a public log. */
export function withholdFailureDetails(receipt: Receipt): Receipt {
  return {
    ...receipt,
    results: receipt.results.map((result) =>
      result.outcome === "proven_fail" ? { ...result, detail: WITHHELD_DETAIL } : result,
    ),
  };
}

export interface VerifyResult {
  model: AppModel;
  probe: ProbeRunResult;
  receipt: Receipt;
  report: string;
  runId: string;
  /** Set when the results stand but cleaning up the test data failed. */
  teardownWarning?: string;
}

/**
 * Runs the whole no-AI pipeline for one contract: discover, seed, probe, judge
 * and tear down. The receipt is unsigned unless the caller passes a Sigstore
 * attestation.
 */
export async function verifyContract(options: VerifyOptions): Promise<VerifyResult> {
  const contract = applyRouteLists(options.contract);
  const started = options.startedAt ?? new Date();
  const startedMs = started.getTime();
  const runId = options.runId ?? newRunId(startedMs);

  const { supabaseUrl, anonKey, serviceKey, dbUrl } = options;
  const given = [supabaseUrl, anonKey, serviceKey, dbUrl].filter((value) => value !== undefined);
  if (given.length !== 0 && given.length !== 4) {
    throw new Error(
      "Give all of supabaseUrl, anonKey, serviceKey and dbUrl, or none of them for an app with no Supabase project.",
    );
  }
  const appOnly = given.length === 0;

  const model =
    options.model ??
    (supabaseUrl === undefined || anonKey === undefined || dbUrl === undefined
      ? discoverAppFromSource(options.appDir)
      : await discoverApp({
          supabaseUrl,
          anonKey,
          dbUrl,
          appDir: options.appDir,
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        }));

  const advisoryRun =
    appOnly ||
    dbUrl === undefined ||
    options.advisoryPlugins === undefined ||
    options.advisoryPlugins.length === 0
      ? undefined
      : await runAdvisories({
          model,
          plugins: options.advisoryPlugins,
          context: options.advisoryContext ?? { query: createReadOnlyQuery(dbUrl) },
        });

  // An app with its own sign-in: two test users are signed in through it,
  // once, when a rule needs them. Their sessions stay in memory.
  const appUsers =
    appOnly &&
    (contract.auth !== undefined || options.appUsers !== undefined) &&
    contract.rules.some((rule) => rule.type === "ownership")
      ? options.appBlocked === undefined
        ? await signInAppUsers({
            ...(contract.auth === undefined ? {} : { auth: contract.auth }),
            ...(options.appUsers === undefined ? {} : { supplied: options.appUsers }),
            appUrl: options.appUrl,
            runId,
            ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
          })
        : // No request may go to the app, and signing up is one.
          { sessions: [], problem: options.appBlocked }
      : undefined;

  const runWithContext = async (seed: SeedResult): Promise<ProbeRunResult> => {
    const context: ProbeContext = createProbeContext({
      ...(supabaseUrl === undefined ? {} : { supabaseUrl }),
      ...(anonKey === undefined ? {} : { anonKey }),
      appUrl: options.appUrl,
      personas: seed.personas,
      seeded: seed.rows,
      ...(supabaseUrl === undefined || serviceKey === undefined
        ? {}
        : {
            repair: createRowRepair({
              supabaseUrl,
              serviceKey,
              model,
              seed,
              ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
            }),
          }),
      tlsHosts: contract.rules.flatMap((rule) => {
        const host = rule.type === "tls" && rule.url !== undefined ? hostOf(rule.url) : undefined;
        return host === undefined ? [] : [host];
      }),
      ...(options.appBlocked === undefined ? {} : { appBlocked: options.appBlocked }),
      ...(seed.contentTypes === undefined ? {} : { uploadContentTypes: seed.contentTypes }),
      appDir: options.appDir,
      ...(appUsers === undefined || appUsers.sessions.length === 0
        ? {}
        : { appSessions: appUsers.sessions }),
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });

    return runProbes({
      contract,
      model,
      context,
      plugins: options.plugins,
      mode: appOnly ? "app-only" : "supabase",
      ...(appUsers?.problem === undefined ? {} : { appUsersProblem: appUsers.problem }),
      ...(appUsers === undefined ? {} : { appUsersTried: true }),
      ...(options.hypotheses === undefined ? {} : { hypotheses: options.hypotheses }),
      ...(seed.skipped.length === 0
        ? {}
        : {
            skippedTables: Object.fromEntries(
              seed.skipped.map((skip) => [skip.table, skip.reason]),
            ),
          }),
    });
  };

  let teardownWarning: string | undefined;
  // With no Supabase project there is nothing to seed or tear down, and the
  // only caller is the anonymous one.
  const probe =
    supabaseUrl === undefined ||
    anonKey === undefined ||
    serviceKey === undefined ||
    dbUrl === undefined
      ? await runWithContext({
          runId,
          personas: [],
          rows: [],
          objects: [],
          skipped: [],
        })
      : await withSeededApp(
          {
            runId,
            supabaseUrl,
            anonKey,
            serviceKey,
            contract,
            model,
            ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
            diagnoseSignUp: async () => {
              const failure = await diagnoseSignUp(dbUrl);
              return failure === undefined ? undefined : explainSignUpFailure(failure);
            },
          },
          runWithContext,
          (error) => {
            teardownWarning =
              `${error.message}. The results stand; the leftover rows are marked VR-${runId} ` +
              "and only exist in your local Supabase.";
          },
        );

  const at = started.toISOString();
  const durationS = Math.max(0, Math.round((Date.now() - startedMs) / 1000));
  const target = options.target ?? "local";
  const advisories = [...(options.advisories ?? []), ...(advisoryRun?.items ?? [])];
  const receipt = buildReceipt({
    contract,
    contractSource: options.contractSource,
    model,
    modelSource: serialiseAppModel(model),
    run: { id: runId, at, runner: options.runner ?? "local", duration_s: durationS },
    probe,
    ...(options.repo === undefined ? {} : { repo: options.repo }),
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    target,
    ...(options.attestation === undefined ? {} : { attestation: options.attestation }),
    ...(options.independence === undefined ? {} : { independence: options.independence }),
    ...(advisories.length === 0 ? {} : { advisories }),
    ...(advisoryRun === undefined ? {} : { advisoryPlugins: advisoryRun.plugins }),
    ...(appOnly ? { mode: "app-only" as const } : {}),
  });

  const report = renderReport({
    appName: contract.app.name,
    contractPath: options.contractPath,
    runId,
    at,
    target,
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    durationS,
    results: receipt.results,
    evidence: probe.evidence,
    receipt,
    ...(options.explanation === undefined ? {} : { explanation: options.explanation }),
    ...(options.fixPrompts === undefined ? {} : { fixPrompts: options.fixPrompts }),
    plain: Object.fromEntries(contract.rules.map((rule) => [rule.id, rule.plain])),
    checksPublicTls: contract.rules.some((rule) => rule.type === "tls"),
    ...(options.localCopy === undefined ? {} : { localCopy: options.localCopy }),
    ruleTables: Object.fromEntries(contract.rules.map((rule) => [rule.id, tablesOf(rule)])),
  });

  return {
    model,
    probe,
    receipt: options.withholdFailureDetails === true ? withholdFailureDetails(receipt) : receipt,
    report,
    runId,
    ...(teardownWarning === undefined ? {} : { teardownWarning }),
  };
}

export { buildReceipt, expiresAfterThirtyDays, sha256, summarise } from "./receipt.js";
export { renderReport, type LocalCopyNote } from "./report.js";
export * from "./methodology.js";
