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
  /**
   * The versioned method the run followed, e.g. vr-core/0.2. Its statement of what a result shows and doesn't show is published with it.
   */
  methodology?: string;
  /**
   * Present when the app has no Supabase project, so no database tests were run: only tests that go through the app itself. Absent on a run against a Supabase app.
   */
  mode?: "app-only";
  /**
   * The app's identity as its contract declares it. Declared, not verified.
   */
  app?: {
    name: string;
    /**
     * The production URL the owner declares. Not tested.
     */
    url?: string;
    /**
     * Who is responsible for the app, as declared.
     */
    owner?: string;
    /**
     * The kind of data the owner says the app holds.
     */
    data?: "none" | "internal" | "personal" | "sensitive";
  };
}
export interface RuleResult {
  rule: string;
  outcome: Outcome;
  detail?: string;
  evidence?: string;
  reason?: string;
}
