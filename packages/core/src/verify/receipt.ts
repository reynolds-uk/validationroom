import { METHODOLOGY_ID } from "./methodology.js";
import { createHash } from "node:crypto";
import type { ProbeRunResult } from "../plugin/types.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract } from "../types/contract.js";
import type { Outcome, Receipt, RuleResult } from "../types/receipt.js";

export interface ReceiptInput {
  contract: Contract;
  /** The contract file's text, hashed into the subject. */
  contractSource: string;
  model: AppModel;
  /** The model's JSON as written by `serialiseAppModel`. */
  modelSource: string;
  run: { id: string; at: string; runner: string; duration_s: number };
  probe: ProbeRunResult;
  repo?: string;
  commit?: string;
  target?: "local" | "ci";
  /** Defaults to `local-unsigned`. A CI run sets `sigstore` before signing. */
  attestation?: "local-unsigned" | "sigstore";
  /** Defaults to 30 days after `run.at`. */
  expiresAt?: string;
  /** The independence block from the AI step. Defaults to no models. */
  independence?: Receipt["independence"];
  /** Advisory items from the AI step. They never replace a probe outcome. */
  advisories?: { rule: string; detail: string }[];
  /** Advisory plugins that ran, e.g. splinter. Their notes are in `advisories`. */
  advisoryPlugins?: { id: string; version: string }[];
  /** `app-only` when the app has no Supabase project. Left out otherwise. */
  mode?: "app-only";
}

const OUTCOMES: Outcome[] = [
  "proven_fail",
  "not_reproduced",
  "advisory",
  "not_tested",
  "not_applicable",
];

export function sha256(value: string): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

export function summarise(results: RuleResult[]): Receipt["summary"] {
  const summary: Receipt["summary"] = {
    proven_fail: 0,
    not_reproduced: 0,
    advisory: 0,
    not_tested: 0,
    not_applicable: 0,
  };

  for (const result of results) {
    if (!OUTCOMES.includes(result.outcome)) {
      throw new Error(`Rule "${result.rule}" has an unknown outcome "${result.outcome}".`);
    }
    summary[result.outcome] += 1;
  }

  return summary;
}

/** 30 days after the run, to the second. */
export function expiresAfterThirtyDays(at: string): string {
  const start = new Date(at);
  if (Number.isNaN(start.getTime())) {
    throw new Error(`Cannot set an expiry from "${at}".`);
  }
  return new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Builds the unsigned receipt predicate. No model decided any result; the
 * independence block says so by listing no models.
 */
export function buildReceipt(input: ReceiptInput): Receipt {
  const builder = input.contract.app.builder;
  const at = input.run.at;
  const results: RuleResult[] = [
    ...input.probe.results,
    ...(input.advisories ?? []).map((advisory) => ({
      rule: advisory.rule,
      outcome: "advisory" as const,
      detail: advisory.detail,
    })),
  ];

  return {
    subject: {
      repo: input.repo ?? "local",
      commit: input.commit ?? "unknown",
      schema_hash: sha256(input.modelSource),
      contract_hash: sha256(input.contractSource),
      target: input.target ?? "local",
    },
    run: input.run,
    independence: input.independence ?? {
      builder_vendor: builder ?? "unknown",
      builder_vendor_source: builder === undefined ? "unknown" : "contract",
      models: [],
      cross_vendor: false,
    },
    plugins: [
      ...input.probe.plugins,
      ...(input.advisoryPlugins ?? []).map((plugin) => ({
        id: plugin.id,
        version: plugin.version,
        digest: sha256(`${plugin.id}@${plugin.version}`),
      })),
    ],
    results,
    summary: summarise(results),
    valid_while: "subject.commit, schema_hash and contract_hash are unchanged",
    expires_at: input.expiresAt ?? expiresAfterThirtyDays(at),
    spec_version: "0.1",
    attestation: input.attestation ?? "local-unsigned",
    methodology: METHODOLOGY_ID,
    ...(input.mode === undefined ? {} : { mode: input.mode }),
    app: {
      name: input.contract.app.name,
      ...(input.contract.app.url === undefined ? {} : { url: input.contract.app.url }),
      ...(input.contract.app.owner === undefined ? {} : { owner: input.contract.app.owner }),
      ...(input.contract.app.data === undefined ? {} : { data: input.contract.app.data }),
    },
  };
}
