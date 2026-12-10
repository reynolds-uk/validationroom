/* eslint-disable */
// Generated from spec/receipt.schema.json — do not edit by hand.

export type Outcome = "proven_fail" | "not_reproduced" | "advisory" | "not_tested" | "not_applicable";

/**
 * The receipt predicate for a ValidationRoom run.
 */
export interface Receipt {
  subject: {
    repo: string;
    commit: string;
    schema_hash: string;
    contract_hash: string;
    target: "local" | "ci";
  };
  run: {
    id: string;
    at: string;
    runner: string;
    duration_s: number;
  };
  independence: {
    builder_vendor: string;
    builder_vendor_source: string;
    models: {
      vendor: string;
      model: string;
      roles: ("rules" | "hypotheses" | "explain")[];
    }[];
    cross_vendor: boolean;
  };
  plugins: {
    id: string;
    version: string;
    digest: string;
  }[];
  results: RuleResult[];
  summary: {
    proven_fail: number;
    not_reproduced: number;
    advisory: number;
    not_tested: number;
    not_applicable: number;
  };
  valid_while: string;
  expires_at: string;
  spec_version: "0.1";
  attestation?: "local-unsigned" | "sigstore";
}
export interface RuleResult {
  rule: string;
  outcome: Outcome;
  detail?: string;
  evidence?: string;
  reason?: string;
}
