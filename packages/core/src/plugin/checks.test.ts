import { describe, expect, it, vi } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import type { ProbeContext } from "../context.js";
import { yamlCheckPlugin } from "./checks.js";

const MODEL = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

const CHECK: Rule = {
  id: "invoice-by-number",
  type: "check",
  table: "public.invoices",
  as: "vr_b",
  request: "GET /api/invoices/{vr_a.id}",
  fail_if: { status: "2xx", contains_marker_of: "vr_a" },
};

function context(status: number, body: unknown) {
  const paths: string[] = [];
  const http = (persona: string): ProbeContext["http"] => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (next) => http(next),
    request: vi.fn(async (input) => {
      paths.push(`${persona} ${input.path}`);
      return { status, headers: {}, body: JSON.stringify(body) };
    }),
  });
  const ctx = {
    personas: {},
    anon: {},
    http: http("anon"),
    seeded: [{ table: "public.invoices", column: "id", value: "inv-a", persona: "vr_a" }],
  } as unknown as ProbeContext;
  return { ctx, paths };
}

async function judge(rule: Rule, status: number, body: unknown) {
  const { ctx, paths } = context(status, body);
  const [probeCase] = yamlCheckPlugin.plan(rule, MODEL, []);
  if (probeCase === undefined) {
    throw new Error("no case");
  }
  const observation = await yamlCheckPlugin.run(probeCase, ctx);
  return { judgement: yamlCheckPlugin.judge(rule, [observation]), paths };
}

describe("YAML checks", () => {
  it("fills in A's seeded id and sends the request as B", async () => {
    const { paths } = await judge(CHECK, 404, {});
    expect(paths).toEqual(["vr_b /api/invoices/inv-a"]);
  });

  it("fails when the status and A's marker both match", async () => {
    const { judgement } = await judge(CHECK, 200, { id: "inv-a", note: "VR-run1-A" });
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("with vr_a's data in the response");
  });

  it("passes when B gets B's own data or a refusal", async () => {
    expect((await judge(CHECK, 200, { note: "VR-run1-B" })).judgement.outcome).toBe(
      "not_reproduced",
    );
    expect((await judge(CHECK, 403, { note: "VR-run1-A" })).judgement.outcome).toBe(
      "not_reproduced",
    );
  });

  it("can fail on status alone", async () => {
    const rule: Rule = { ...CHECK, request: "POST /api/admin/reset", fail_if: { status: "2xx" } };
    expect((await judge(rule, 200, {})).judgement.outcome).toBe("proven_fail");
  });

  it("is not tested when the check is written wrongly", async () => {
    const rule: Rule = { ...CHECK, request: "fetch the invoice" };
    expect((await judge(rule, 200, {})).judgement.outcome).toBe("not_tested");
  });
});
