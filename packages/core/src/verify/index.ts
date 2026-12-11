import type { ProbeContext } from "../context.js";
import { createProbeContext } from "../context.js";
import { discoverApp, serialiseAppModel } from "../discover/index.js";
import type { ProbePlugin, ProbeRunResult } from "../plugin/types.js";
import { runProbes } from "../plugin/runner.js";
import { newRunId, withSeededApp, type SeedResult } from "../seed/index.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract } from "../types/contract.js";
import type { Receipt } from "../types/receipt.js";
import { buildReceipt } from "./receipt.js";
import { renderReport } from "./report.js";

export interface VerifyOptions {
  /** The folder that contains the Next app's `app/` directory. */
  appDir: string;
  contractPath: string;
  contract: Contract;
  /** The contract file's text, hashed into the receipt. */
  contractSource: string;
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  dbUrl: string;
  appUrl: string;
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
  fetchImpl?: typeof fetch;
}

export interface VerifyResult {
  model: AppModel;
  probe: ProbeRunResult;
  receipt: Receipt;
  report: string;
  runId: string;
}

/**
 * Runs the whole no-AI pipeline for one contract: discover, seed, probe, judge
 * and tear down. The receipt is unsigned and marked as such.
 */
export async function verifyContract(options: VerifyOptions): Promise<VerifyResult> {
  const started = options.startedAt ?? new Date();
  const startedMs = started.getTime();
  const runId = options.runId ?? newRunId(startedMs);

  const model = await discoverApp({
    supabaseUrl: options.supabaseUrl,
    anonKey: options.anonKey,
    dbUrl: options.dbUrl,
    appDir: options.appDir,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  });

  const probe = await withSeededApp(
    {
      runId,
      supabaseUrl: options.supabaseUrl,
      anonKey: options.anonKey,
      serviceKey: options.serviceKey,
      contract: options.contract,
      model,
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    },
    async (seed: SeedResult) => {
      const context: ProbeContext = createProbeContext({
        supabaseUrl: options.supabaseUrl,
        anonKey: options.anonKey,
        appUrl: options.appUrl,
        personas: seed.personas,
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      });

      return runProbes({
        contract: options.contract,
        model,
        context,
        plugins: options.plugins,
      });
    },
  );

  const at = started.toISOString();
  const durationS = Math.max(0, Math.round((Date.now() - startedMs) / 1000));
  const target = options.target ?? "local";
  const receipt = buildReceipt({
    contract: options.contract,
    contractSource: options.contractSource,
    model,
    modelSource: serialiseAppModel(model),
    run: { id: runId, at, runner: options.runner ?? "local", duration_s: durationS },
    probe,
    ...(options.repo === undefined ? {} : { repo: options.repo }),
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    target,
    ...(options.attestation === undefined ? {} : { attestation: options.attestation }),
  });

  const report = renderReport({
    appName: options.contract.app.name,
    contractPath: options.contractPath,
    runId,
    at,
    target,
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    durationS,
    results: probe.results,
    evidence: probe.evidence,
    receipt,
  });

  return { model, probe, receipt, report, runId };
}

export { buildReceipt, expiresAfterThirtyDays, sha256, summarise } from "./receipt.js";
export { renderReport } from "./report.js";
