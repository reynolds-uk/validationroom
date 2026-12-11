import { describe, expect, it, vi } from "vitest";
import type { AppModel, ProbeContext, Rule } from "@validationroom/core";
import { routeIsolationPlugin } from "./isolation.js";

const MODEL = {
  tables: [{ schema: "public", name: "expenses", rls_enabled: true, policies: [], columns: [] }],
  storage_buckets: [],
  auth: {},
  api_routes: [],
} as unknown as AppModel;

const RULE: Rule = {
  id: "expense-route-owner-only",
  type: "route_isolation",
  table: "public.expenses",
  routes: ["GET /api/expenses/[id]"],
};

/** An app whose route answers each persona with the given status and body. */
function context(answers: Record<string, { status: number; body: unknown }>) {
  const paths: string[] = [];
  const http = (persona: string): ProbeContext["http"] => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (next) => http(next),
    request: vi.fn(async (input) => {
      paths.push(`${persona} ${input.path}`);
      const answer = answers[persona] ?? { status: 401, body: {} };
      return { status: answer.status, headers: {}, body: JSON.stringify(answer.body) };
    }),
  });
  const ctx = {
    personas: {},
    anon: {},
    http: http("anon"),
    seeded: [
      { table: "public.expenses", column: "id", value: "exp-a", persona: "vr_a" },
      { table: "public.expenses", column: "id", value: "exp-b", persona: "vr_b" },
    ],
  } as unknown as ProbeContext;
  return { ctx, paths };
}

async function outcome(answers: Record<string, { status: number; body: unknown }>) {
  const { ctx, paths } = context(answers);
  const cases = routeIsolationPlugin.plan(RULE, MODEL, []);
  const observations = [];
  for (const probeCase of cases) {
    observations.push(await routeIsolationPlugin.run(probeCase, ctx));
  }
  return { judgement: routeIsolationPlugin.judge(RULE, observations), paths };
}

const OWN_ROW = { status: 200, body: { id: "exp-a", description: "VR-run1-A" } };

describe("route isolation", () => {
  it("plans a control and a probe per route, both with A's id", async () => {
    const { paths } = await outcome({ vr_a: OWN_ROW, vr_b: { status: 404, body: {} } });
    expect(paths).toEqual(["vr_a /api/expenses/exp-a", "vr_b /api/expenses/exp-a"]);
  });

  it("fails when B gets A's row", async () => {
    const { judgement } = await outcome({ vr_a: OWN_ROW, vr_b: OWN_ROW });
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("Test user vr_b got vr_a's public.expenses row");
  });

  it("passes when B is refused and A can read their own row", async () => {
    const { judgement } = await outcome({ vr_a: OWN_ROW, vr_b: { status: 404, body: {} } });
    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("is not tested when the app doesn't accept the test session", async () => {
    const { judgement } = await outcome({
      vr_a: { status: 401, body: {} },
      vr_b: { status: 401, body: {} },
    });
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("didn't accept the test session");
  });

  it("leaves non-GET routes and routes without an id alone", () => {
    const cases = routeIsolationPlugin.plan(
      { ...RULE, routes: ["DELETE /api/expenses/[id]", "GET /api/expenses"] },
      MODEL,
      [],
    );
    const problems = cases.map((probeCase) => (probeCase.params as { problem?: string }).problem);
    expect(problems.every((problem) => problem !== undefined)).toBe(true);
  });
});
