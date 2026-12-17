import type { AppModel, Contract } from "@validationroom/core";
import { describe, expect, it } from "vitest";
import { coverage, renderResults, routesTried } from "./results.js";
import { makeStyle } from "./style.js";

const contract: Contract = {
  version: "0.1",
  app: { name: "expenses" },
  rules: [
    {
      id: "expenses-owner-isolation",
      type: "isolation",
      table: "public.expenses",
      owner: "user_id",
      operations: ["select", "update"],
      plain: "Users can only see and change their own expenses.",
    },
    {
      id: "profiles-owner-isolation",
      type: "isolation",
      table: "public.profiles",
      owner: "id",
      operations: ["select"],
      plain: "Users can only see their own profile.",
    },
    { id: "reports-bucket", type: "storage_private", bucket: "reports" },
  ],
};

function table(name: string): AppModel["tables"][number] {
  return { schema: "public", name, columns: [], rls_enabled: true, policies: [] };
}

const model = {
  tables: [table("expenses"), table("profiles"), table("invoices")],
  storage_buckets: [],
  auth: {},
  api_routes: [],
} as unknown as AppModel;

describe("coverage", () => {
  it("lists the tables no rule mentions", () => {
    expect(coverage(contract, model)).toEqual({
      tables: ["public.expenses", "public.profiles", "public.invoices"],
      covered: ["public.expenses", "public.profiles"],
      uncovered: ["public.invoices"],
    });
  });
});

describe("coverage of checks", () => {
  it("counts a check that calls a table through Supabase's REST API", () => {
    const withCheck: Contract = {
      ...contract,
      rules: [
        ...contract.rules,
        {
          id: "no-anon-invoice-writes",
          type: "check",
          as: "anon",
          request: "POST supabase:/rest/v1/invoices",
          fail_if: { status: "not 401, 403" },
        },
      ],
    };
    expect(coverage(withCheck, model).uncovered).toEqual([]);
  });
});

describe("coverage of journeys", () => {
  it("counts the tables a journey's steps call, or the table it names", () => {
    const withJourneys: Contract = {
      ...contract,
      rules: [
        ...contract.rules,
        {
          id: "invoice-journey",
          type: "journey",
          steps: [
            { as: "vr_a", request: "POST supabase:/rest/v1/invoices", save: { invoice: "id" } },
            { as: "vr_b", request: "GET supabase:/rest/v1/invoices?id=eq.{invoice}" },
            { as: "vr_b", request: "GET /api/health" },
          ],
        },
      ],
    };
    expect(coverage(withJourneys, model).uncovered).toEqual([]);

    const named: Contract = {
      ...contract,
      rules: [
        ...contract.rules,
        {
          id: "invoice-journey",
          type: "journey",
          table: "public.invoices",
          steps: [{ as: "vr_a", request: "GET /api/invoices" }],
        },
      ],
    };
    expect(coverage(named, model).uncovered).toEqual([]);
  });
});

describe("renderResults", () => {
  it("leads with the problem in plain English", () => {
    const lines = renderResults({
      contract,
      results: [
        {
          rule: "expenses-owner-isolation",
          outcome: "proven_fail",
          detail: "vr_b read 3 of vr_a's rows from public.expenses",
        },
        { rule: "profiles-owner-isolation", outcome: "not_reproduced" },
        { rule: "reports-bucket", outcome: "not_tested", reason: "bucket not found" },
        { rule: "splinter:function_search_path_mutable", outcome: "advisory" },
      ],
      coverage: coverage(contract, model),
      style: makeStyle(false),
    });
    const text = lines.join("\n");
    expect(text).toContain("1 problem found");
    expect(text).toContain("✗ Users can only see and change their own expenses");
    expect(text).toContain("vr_b read 3 of vr_a's rows");
    expect(text).toContain("Held up under test (1)");
    expect(text).toContain("✓ Users can only see their own profile");
    expect(text).toContain("reports-bucket (bucket not found)");
    expect(text).toContain("rules cover 2 of 3 tables; no rule for public.invoices");
    expect(text).toContain("1 advisory note");
    expect(text).not.toMatch(/secure|safe|certified|guaranteed/i);
  });

  it("says when nothing was reproduced", () => {
    const lines = renderResults({
      contract,
      results: [{ rule: "expenses-owner-isolation", outcome: "not_reproduced" }],
      style: makeStyle(false),
    });
    expect(lines.join("\n")).toContain("No problems reproduced");
  });
});

describe("views and serious linter findings", () => {
  const withViews = {
    ...model,
    views: [
      { schema: "public", name: "totals", security_invoker: false, anon_can_select: true, authenticated_can_select: false, base_tables: [] },
      { schema: "public", name: "internal", security_invoker: false, anon_can_select: false, authenticated_can_select: false, base_tables: [] },
    ],
  } as AppModel;

  it("counts a view the API serves, and not one it doesn't", () => {
    const measured = coverage(contract, withViews);
    expect(measured.tables).toContain("public.totals");
    expect(measured.tables).not.toContain("public.internal");
    const text = renderResults({ contract, results: [], coverage: measured, style: makeStyle(false) }).join("\n");
    expect(text).toContain("tables and views");
    expect(text).toContain("public.totals (a view)");
  });

  it("shows what the linter calls an error instead of folding it into a count", () => {
    const text = renderResults({
      contract,
      results: [
        {
          rule: "splinter:security_definer_view_public_totals",
          outcome: "advisory",
          detail:
            "Security Definer View (ERROR). View \\`public.totals\\` is defined with the SECURITY DEFINER property. Remediation: https://example.test",
        },
        { rule: "splinter:unused_index", outcome: "advisory", detail: "Unused Index (INFO). Index x." },
      ],
      style: makeStyle(false),
    }).join("\n");
    expect(text).toContain("Worth a look (1)");
    expect(text).toContain("Security Definer View: View `public.totals` is defined with the SECURITY DEFINER property.");
    expect(text).toContain("1 other advisory note");
  });
});

describe("routesTried", () => {
  it("names the routes a rule that held was tried on", () => {
    const routes: [string, ...string[]] = ["GET /a", "POST /a", "GET /b", "GET /c", "GET /d", "GET /e", "GET /f", "GET /g"];
    expect(routesTried({ id: "r", type: "route_auth", routes })).toBe(
      "Tried 8 routes: GET /a, POST /a, GET /b, GET /c, GET /d, GET /e and 2 more",
    );
    expect(routesTried({ id: "r", type: "route_auth", routes: ["GET /a"] })).toBeUndefined();
    expect(routesTried({ id: "k", type: "client_secrets" })).toBeUndefined();
    expect(routesTried(undefined)).toBeUndefined();
  });
});
