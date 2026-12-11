import { describe, expect, it, vi } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import type { ProbeContext } from "../context.js";
import { parseStatus, yamlCheckPlugin } from "./checks.js";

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

  it("can fail on any status except the ones listed", async () => {
    const rule: Rule = {
      ...CHECK,
      table: undefined,
      as: "anon",
      request: "POST /api/log/head",
      fail_if: { status: "not 401, 403" },
    };
    expect((await judge(rule, 401, {})).judgement.outcome).toBe("not_reproduced");
    expect((await judge(rule, 403, {})).judgement.outcome).toBe("not_reproduced");
    expect((await judge(rule, 400, {})).judgement.outcome).toBe("proven_fail");
    expect((await judge(rule, 201, {})).judgement.outcome).toBe("proven_fail");
  });

  it("is not tested when the status can't be read", async () => {
    const rule: Rule = { ...CHECK, fail_if: { status: "sometimes" } };
    expect((await judge(rule, 200, {})).judgement.outcome).toBe("not_tested");
  });
});

describe("bodies", () => {
  it("sends the check's body with the request", async () => {
    const sent: (string | undefined)[] = [];
    const http: ProbeContext["http"] = {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => http,
      request: vi.fn(async (input) => {
        sent.push(input.body);
        return { status: 403, headers: {}, body: "{}" };
      }),
    };
    const ctx = { personas: {}, anon: {}, http, seeded: [] } as unknown as ProbeContext;
    const rule: Rule = {
      id: "no-anon-writes",
      type: "check",
      as: "anon",
      request: "POST /api/notes",
      body: { note: "hello" },
      fail_if: { status: "2xx" },
    };
    const [probeCase] = yamlCheckPlugin.plan(rule, MODEL, []);
    if (probeCase === undefined) {
      throw new Error("no case");
    }
    await yamlCheckPlugin.run(probeCase, ctx);
    expect(sent).toEqual(['{"note":"hello"}']);
  });

  it("won't PATCH Supabase with an empty body, because PostgREST does nothing with one", async () => {
    const rule: Rule = {
      ...CHECK,
      table: undefined,
      as: "anon",
      request: "PATCH supabase:/rest/v1/receipts?seq=gt.0",
      fail_if: { status: "not 401, 403" },
    };
    const { judgement } = await judge(rule, 204, {});
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("PostgREST changes nothing");
  });
});

describe("parseStatus", () => {
  it("reads codes, classes, lists and not", () => {
    expect(parseStatus(403)).toEqual({ negate: false, parts: ["403"] });
    expect(parseStatus("2xx")).toEqual({ negate: false, parts: ["2xx"] });
    expect(parseStatus("401 or 403")).toEqual({ negate: false, parts: ["401", "403"] });
    expect(parseStatus("not 401, 403")).toEqual({ negate: true, parts: ["401", "403"] });
    expect(parseStatus("teapot")).toBeUndefined();
    expect(parseStatus(42)).toBeUndefined();
  });
});
