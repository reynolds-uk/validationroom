import type { ProbeContext } from "../context.js";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import type { RuleResult } from "../types/receipt.js";

export type RuleType = Rule["type"];
export type TargetKind =
  | "supabase-rest"
  | "supabase-storage"
  | "app-http"
  | "public-tls"
  | "app-files";

/**
 * Model-generated extra parameters for a probe case. M4 fills these; the runner
 * passes them through untouched and never lets them change a judgement.
 */
export interface Hypothesis {
  rule: string;
  case?: Readonly<Record<string, unknown>>;
}

/** One probe the plugin wants the runner to execute. */
export interface ProbeCase {
  /** Unique within a plugin's plan, e.g. "isolation:select:vr_b->vr_a". */
  id: string;
  rule: string;
  /** The persona that performs the action, or "anon". */
  persona: string;
  /** One line for the report. */
  description: string;
  /** Plugin-specific data. The runner treats it as opaque. */
  params?: Readonly<Record<string, unknown>>;
}

export type FingerprintType = "empty" | "object" | "array" | "text" | "other";

/** The shape of a response without its values. */
export interface ResponseFingerprint {
  type: FingerprintType;
  /** Sorted field names for objects, or the union of item fields for arrays. */
  fields?: string[];
  /** Number of items when the body is an array. */
  items?: number;
}

/** The facts a probe observed. A judge reads these; no model output is involved. */
export interface ProbeObservation {
  case: string;
  persona: string;
  operation: string;
  /** Method and path only. Never a full URL with a key or token in it. */
  request: string;
  /** HTTP status, or null when no request completed. */
  status: number | null;
  fingerprint: ResponseFingerprint;
  /** Seed markers found in the response. */
  markers: string[];
  /** Rows or objects returned. */
  count: number;
  /** Effect of a write probe, checked by reading back as the row's owner. */
  effect?: "none" | "created" | "changed" | "deleted";
  /** Set when the probe could not run; the judge must turn this into not_tested. */
  error?: string;
  /** Raw body. The runner redacts it before storing evidence. */
  body?: unknown;
}

export type ProbeOutcome = "proven_fail" | "not_reproduced" | "not_tested" | "not_applicable";

/** A judge's reading of the observations. Pure and deterministic. */
export interface RuleJudgement {
  outcome: ProbeOutcome;
  detail?: string;
  reason?: string;
  /** The ProbeCase id that supports the outcome, mapped to an evidence id by the runner. */
  evidence_case?: string;
}

export interface ProbePermissions {
  targets: TargetKind[];
  /** Probe plugins never receive the service role; this must be false. */
  needsServiceRole: boolean;
}

export interface ProbePlugin {
  id: string;
  version: string;
  handles: RuleType[];
  permissions: ProbePermissions;
  plan(rule: Rule, model: AppModel, hypotheses: Hypothesis[]): ProbeCase[];
  run(probeCase: ProbeCase, context: ProbeContext): Promise<ProbeObservation>;
  judge(rule: Rule, observations: ProbeObservation[]): RuleJudgement;
}

/** A redacted response body, kept locally so a report can explain a result. */
export interface EvidenceEntry {
  id: string;
  case: string;
  plugin: string;
  rule: string;
  persona: string;
  operation: string;
  request: string;
  status: number | null;
  fingerprint: ResponseFingerprint;
  markers: string[];
  count: number;
  effect?: "none" | "created" | "changed" | "deleted";
  error?: string;
  body: unknown;
}

export interface ProbeRunResult {
  results: RuleResult[];
  evidence: EvidenceEntry[];
  plugins: { id: string; version: string; digest: string }[];
  cases_planned: number;
  cases_run: number;
}
