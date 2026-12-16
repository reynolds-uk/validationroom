import { describe, expect, it } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { Contract } from "../types/contract.js";
import type { ProbeRunResult } from "../plugin/types.js";
import { buildReceipt, expiresAfterThirtyDays, summarise } from "./receipt.js";
import { renderReport } from "./report.js";
import { WITHHELD_DETAIL, withholdFailureDetails } from "./index.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const CONTRACT: Contract = {
  version: "0.1",
  app: { name: "expenses-portal", builder: "anthropic" },
  rules: [
    {
      id: "expenses-owner-only",
      type: "isolation",
      table: "public.expenses",
      owner: "user_id",
      operations: ["select"],
    },
    { id: "profiles-private", type: "private", tables: ["public.profiles"] },
  ],
};

const PROBE: ProbeRunResult = {
  results: [
    {
      rule: "expenses-owner-only",
      outcome: "proven_fail",
      detail: "vr_a read vr_b's row",
      evidence: "ev_1",
    },
    {
      rule: "profiles-private",
      outcome: "not_tested",
      reason: 'No probe plugin handles the "private" rule type.',
    },
  ],
  evidence: [
    {
      id: "ev_1",
      case: "isolation:select:vr_a->vr_b",
      plugin: "vr/supabase-isolation",
      rule: "expenses-owner-only",
      persona: "vr_a",
      operation: "select",
      request: "GET /rest/v1/expenses",
      status: 200,
      fingerprint: { type: "array", items: 1, fields: ["description"] },
      markers: ["VR-run42-B"],
      count: 1,
      body: [{ description: "VR-run42-B" }],
    },
  ],
  plugins: [{ id: "vr/supabase-isolation", version: "0.1.0", digest: "sha256:abc" }],
  cases_planned: 1,
  cases_run: 1,
};

const RUN = { id: "vr_test", at: "2026-12-10T19:00:00.000Z", runner: "local", duration_s: 12 };

function receipt(extra: Partial<Parameters<typeof buildReceipt>[0]> = {}) {
  return buildReceipt({
    contract: CONTRACT,
    contractSource: "rules: []\n",
    model: MODEL,
    modelSource: '{"tables":[]}',
    run: RUN,
    probe: PROBE,
    repo: "github.com/acme/expenses",
    commit: "9f2c",
    ...extra,
  });
}

describe("summarise", () => {
  it("counts every outcome", () => {
    expect(summarise(PROBE.results)).toEqual({
      proven_fail: 1,
      not_reproduced: 0,
      advisory: 0,
      not_tested: 1,
      not_applicable: 0,
    });
  });

  it("rejects an outcome it does not know", () => {
    expect(() => summarise([{ rule: "x", outcome: "passed" as never }])).toThrow(/unknown outcome/);
  });
});

describe("expiresAfterThirtyDays", () => {
  it("adds exactly 30 days", () => {
    expect(expiresAfterThirtyDays("2026-12-10T19:00:00.000Z")).toBe("2027-01-09T19:00:00.000Z");
  });

  it("rejects an unreadable date", () => {
    expect(() => expiresAfterThirtyDays("not a date")).toThrow(/Cannot set an expiry/);
  });
});

describe("buildReceipt", () => {
  it("binds the receipt to the commit, schema and contract", () => {
    const built = receipt();

    expect(built.subject.repo).toBe("github.com/acme/expenses");
    expect(built.subject.commit).toBe("9f2c");
    expect(built.subject.target).toBe("local");
    expect(built.subject.schema_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(built.subject.contract_hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(built.subject.schema_hash).not.toBe(built.subject.contract_hash);
  });

  it("marks a local run unsigned and records no model as having decided", () => {
    const built = receipt();

    expect(built.attestation).toBe("local-unsigned");
    expect(built.independence.models).toEqual([]);
    expect(built.independence.cross_vendor).toBe(false);
    expect(built.independence.builder_vendor).toBe("anthropic");
    expect(built.spec_version).toBe("0.1");
    expect(built.valid_while).toContain("subject.commit");
    expect(built.expires_at).toBe("2027-01-09T19:00:00.000Z");
  });

  it("keeps every result and its summary", () => {
    const built = receipt();

    expect(built.results).toEqual(PROBE.results);
    expect(built.summary.proven_fail).toBe(1);
    expect(built.summary.not_tested).toBe(1);
    expect(built.plugins).toEqual(PROBE.plugins);
  });

  it("names advisory plugins next to probe plugins", () => {
    const built = receipt({ advisoryPlugins: [{ id: "vr/splinter", version: "0.1.0" }] });

    expect(built.plugins).toHaveLength(2);
    expect(built.plugins[1]).toMatchObject({ id: "vr/splinter", version: "0.1.0" });
    expect(built.plugins[1]?.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it("contains no banned verdict wording", () => {
    const text = JSON.stringify(receipt()).toLowerCase();
    expect(text).not.toContain("secure");
    expect(text).not.toContain("certified");
  });

  it("records the independence block the AI step computed", () => {
    const built = buildReceipt({
      contract: CONTRACT,
      contractSource: "rules: []\n",
      model: MODEL,
      modelSource: '{"tables":[]}',
      run: RUN,
      probe: PROBE,
      independence: {
        builder_vendor: "anthropic",
        builder_vendor_source: "commit-trailers",
        models: [
          { vendor: "anthropic", model: "cheap", roles: ["rules", "hypotheses"] },
          { vendor: "openai", model: "cheap", roles: ["explain"] },
        ],
        cross_vendor: true,
      },
    });

    expect(built.independence.cross_vendor).toBe(true);
    expect(built.independence.models).toHaveLength(2);
  });

  it("adds advisory items without replacing a probe outcome", () => {
    const built = buildReceipt({
      contract: CONTRACT,
      contractSource: "rules: []\n",
      model: MODEL,
      modelSource: '{"tables":[]}',
      run: RUN,
      probe: PROBE,
      advisories: [{ rule: "advisory-1", detail: "The owner column may be nullable." }],
    });

    expect(built.results).toHaveLength(PROBE.results.length + 1);
    expect(built.results.at(-1)).toEqual({
      rule: "advisory-1",
      outcome: "advisory",
      detail: "The owner column may be nullable.",
    });
    expect(built.summary.advisory).toBe(1);
    expect(built.summary.proven_fail).toBe(1);
  });
});

describe("app-only receipts", () => {
  it("records the mode only when the app has no Supabase project", () => {
    expect(receipt().mode).toBeUndefined();
    expect(receipt({ mode: "app-only" }).mode).toBe("app-only");
  });

  it("says in the report that no database tests were run", () => {
    const withMode = receipt({ mode: "app-only" });
    const base = {
      appName: "dashboard",
      contractPath: "validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      durationS: 3,
      evidence: PROBE.evidence,
    };
    const text = renderReport({ ...base, results: withMode.results, receipt: withMode });
    expect(text).toContain("Mode: app only");
    expect(text).toContain("no database tests were run");
    const plain = renderReport({ ...base, results: receipt().results, receipt: receipt() });
    expect(plain).not.toContain("Mode: app only");
  });
});

describe("renderReport", () => {
  function report() {
    return renderReport({
      appName: "expenses-portal",
      contractPath: "/tmp/validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      commit: "9f2c",
      durationS: 12,
      results: PROBE.results,
      evidence: PROBE.evidence,
      receipt: receipt(),
    });
  }

  it("lists every rule with its outcome", () => {
    const text = report();
    expect(text).toContain("| expenses-owner-only | proven_fail |");
    expect(text).toContain("| profiles-private | not_tested |");
    expect(text).toContain("Summary: 1 proven_fail");
  });

  it("names the rules that were not tested instead of skipping them", () => {
    const text = report();
    expect(text).toContain("## Rules that were not tested");
    expect(text).toContain('`profiles-private`: No probe plugin handles the "private" rule type.');
  });

  it("includes the redacted evidence and the decisive case", () => {
    const text = report();
    expect(text).toContain("### ev_1: vr/supabase-isolation / expenses-owner-only");
    expect(text).toContain("VR-run42-B");
    expect(text).toContain("## Decisive evidence");
    expect(text).toContain("expenses-owner-only: ev_1");
  });

  it("leads with what broke, in the contract's own words", () => {
    const text = renderReport({
      appName: "expenses-portal",
      contractPath: "/home/runner/work/app/validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "ci",
      durationS: 1,
      results: [
        { rule: "route-owner-only", outcome: "proven_fail", detail: "vr_b got vr_a's row." },
        { rule: "lint-1", outcome: "advisory", detail: "Unindexed foreign key." },
      ],
      evidence: [],
      receipt: receipt(),
      plain: { "route-owner-only": "The API only returns the caller's own rows." },
    });
    expect(text).toContain("## What broke (1)");
    expect(text).toContain(
      "- The API only returns the caller's own rows. vr_b got vr_a's row. Rule `route-owner-only`.",
    );
    expect(text).toContain("Contract: `validationroom.yaml`");
    expect(text.indexOf("## What broke")).toBeLessThan(text.indexOf("## Results"));
    expect(text).not.toContain("| lint-1 |");
    expect(text).toContain("<summary>1 advisory note. These are suggestions, not failures.</summary>");
  });

  it("says when no rule broke", () => {
    const text = renderReport({
      appName: "expenses-portal",
      contractPath: "validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      durationS: 1,
      results: [{ rule: "a", outcome: "not_reproduced" }],
      evidence: [],
      receipt: receipt(),
      checksPublicTls: true,
    });
    expect(text).toContain("No rule broke. 1 held up under test.");
    expect(text).toContain("Apart from ordinary TLS handshakes");
  });

  it("says when the local copy was built round the app's migrations, and which results that touches", () => {
    const base = {
      appName: "expenses-portal",
      contractPath: "validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      durationS: 1,
      results: [
        { rule: "expenses-owner-only", outcome: "proven_fail" as const, detail: "vr_b read vr_a's row." },
        { rule: "notes-owner-only", outcome: "not_reproduced" as const },
      ],
      evidence: [],
      receipt: receipt(),
      ruleTables: { "expenses-owner-only": ["public.expenses"], "notes-owner-only": ["public.notes"] },
    };
    const text = renderReport({
      ...base,
      localCopy: { builtAt: "2026-12-12T12:00:00Z", differences: 3, tablesThatMayDiffer: ["public.expenses"] },
    });
    expect(text).toContain("## The local copy");
    expect(text).toContain("3 statements didn't apply as written");
    expect(text).toContain("may differ from the live app, and so may results on them: `public.expenses`.");
    expect(text).toContain(
      "| expenses-owner-only | proven_fail | vr_b read vr_a's row. The local copy of this rule's table may differ from the live app. |",
    );
    expect(text).toContain("| notes-owner-only | not_reproduced |  |");
    expect(text).toMatch(/Rule `expenses-owner-only`\. The local copy of this rule's table may differ/);

    const dataOnly = renderReport({
      ...base,
      localCopy: { builtAt: "2026-12-12T12:00:00Z", differences: 1, tablesThatMayDiffer: [] },
    });
    expect(dataOnly).toContain("1 statement didn't apply as written");
    expect(dataOnly).toContain("so the results aren't affected.");

    expect(renderReport(base)).not.toContain("## The local copy");
  });

  it("escapes a pipe in a detail so the table survives", () => {
    const text = renderReport({
      appName: "expenses-portal",
      contractPath: "/tmp/validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      durationS: 1,
      results: [{ rule: "a", outcome: "not_reproduced", detail: "a | b" }],
      evidence: [],
      receipt: { ...receipt(), results: [{ rule: "a", outcome: "not_reproduced" }] },
    });
    expect(text).toContain("| a | not_reproduced | a \\| b |");
  });

  it("does not claim the app is secure or certified", () => {
    const text = report().toLowerCase();
    expect(text).not.toContain("secure");
    expect(text).not.toContain("certified");
  });

  it("includes the model explanation and fix prompts", () => {
    const text = renderReport({
      appName: "expenses-portal",
      contractPath: "/tmp/validationroom.yaml",
      runId: "vr_test",
      at: RUN.at,
      target: "local",
      durationS: 1,
      results: PROBE.results,
      evidence: PROBE.evidence,
      receipt: receipt(),
      explanation: "One rule failed; the other could not be tested.",
      fixPrompts: [{ rule: "expenses-owner-only", prompt: "Scope the select to the owner." }],
    });

    expect(text).toContain("## Explanation");
    expect(text).toContain("One rule failed");
    expect(text).toContain("## Fix prompts");
    expect(text).toContain("### expenses-owner-only");
    expect(text).toContain("Scope the select to the owner.");
  });
});

describe("withholdFailureDetails", () => {
  it("keeps each rule and outcome but drops which request got through", () => {
    const base = receipt();
    const withheld = withholdFailureDetails({
      ...base,
      results: [
        { rule: "a", outcome: "proven_fail", detail: "vr_b read vr_a's row via GET /api/x/1" },
        { rule: "b", outcome: "not_reproduced" },
      ],
    });
    expect(withheld.results).toEqual([
      { rule: "a", outcome: "proven_fail", detail: WITHHELD_DETAIL },
      { rule: "b", outcome: "not_reproduced" },
    ]);
    expect(JSON.stringify(withheld)).not.toContain("GET /api/x/1");
  });
});
