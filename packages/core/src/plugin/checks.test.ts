import { describe, expect, it, vi } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import type { ProbeContext } from "../context.js";
import { parseStatus, planRequest, serverFnId, serverFnThrew, yamlCheckPlugin } from "./checks.js";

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

describe("server functions", () => {
  const MODULE = `
export const openNotes = createServerFn({ method: "GET" }).handler(createClientRpc("id-open"));
export const guardedNotes = createServerFn({ method: "GET" }).handler(createClientRpc("id-guarded"));
export const local = createServerFn({ method: "GET" });
export const saveNote = createServerFn({ method: "POST" }).validator((d) => d).handler(createClientRpc("id-save"));
`;
  const WITH_FNS = {
    ...MODEL,
    server_functions: [
      { name: "openNotes", method: "GET", file: "src/lib/notes.ts" },
      { name: "saveNote", method: "POST", file: "src/lib/notes.ts" },
    ],
  } as typeof MODEL;

  function rule(request: string, extra: Partial<Rule> = {}): Rule {
    return { id: "fn", type: "check", as: "anon", request, fail_if: { status: "2xx" }, ...extra } as Rule;
  }

  async function call(request: string, status: number, moduleText = MODULE, extra: Partial<Rule> = {}, answer = "[]") {
    const paths: string[] = [];
    const http: ProbeContext["http"] = {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => http,
      request: vi.fn(async (input) => {
        paths.push(`${input.method} ${input.path}`);
        return input.path.startsWith("/_serverFn/")
          ? { status, headers: {}, body: answer }
          : { status: 200, headers: {}, body: moduleText };
      }),
    };
    const ctx = { personas: {}, anon: {}, http, seeded: [] } as unknown as ProbeContext;
    const checked = rule(request, extra);
    const [probeCase] = yamlCheckPlugin.plan(checked, WITH_FNS, []);
    if (probeCase === undefined) {
      throw new Error("no case");
    }
    const observation = await yamlCheckPlugin.run(probeCase, ctx);
    return { judgement: yamlCheckPlugin.judge(checked, [observation]), paths };
  }

  it("reads each function's own address from the browser module", () => {
    expect(serverFnId(MODULE, "openNotes")).toBe("id-open");
    expect(serverFnId(MODULE, "saveNote")).toBe("id-save");
    // One with no handler doesn't borrow the next one's address.
    expect(serverFnId(MODULE, "local")).toBeUndefined();
    expect(serverFnId(MODULE, "Notes")).toBeUndefined();
    expect(serverFnId(MODULE, "missing")).toBeUndefined();
    expect(planRequest("GET serverfn:openNotes")).toEqual({ method: "GET", target: "serverfn", path: "openNotes" });
  });

  it("fails when the function answers a visitor", async () => {
    const { judgement, paths } = await call("GET serverfn:openNotes", 200);
    expect(paths).toEqual(["GET /src/lib/notes.ts", "GET /_serverFn/id-open"]);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("GET serverfn:openNotes");
  });

  it("holds when the function refuses, and says so when the answer proves nothing", async () => {
    expect((await call("GET serverfn:openNotes", 401)).judgement.outcome).toBe("not_reproduced");
    for (const status of [404, 405, 500]) {
      const { judgement } = await call("POST serverfn:saveNote", status);
      expect(judgement.outcome).toBe("not_tested");
      expect(judgement.reason).toContain(`HTTP ${status}`);
    }
  });

  it("is not tested when the function throws, which the framework answers as 200", async () => {
    const threw = '{"t":10,"i":0,"p":{"k":["error"],"v":[{"t":25,"i":1,"s":{"message":{"t":1,"s":"secret text"}}}]},"o":0}';
    const { judgement } = await call("POST serverfn:saveNote", 200, MODULE, {}, threw);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("threw an error");
    expect(judgement.reason).not.toContain("secret text");
    const result = '{"t":10,"i":0,"p":{"k":["result"],"v":[{"t":9,"i":1,"a":[]}]},"o":0}';
    expect((await call("GET serverfn:openNotes", 200, MODULE, {}, result)).judgement.outcome).toBe("proven_fail");
    expect(serverFnThrew({ error: "x" })).toBe(true);
    expect(serverFnThrew({ error: "x", result: 1 })).toBe(false);
    expect(serverFnThrew("text")).toBe(false);
    expect(serverFnThrew(null)).toBe(false);
  });

  it("is not tested when the function or its address can't be found", async () => {
    const unknown = await call("GET serverfn:nothing", 200);
    expect(unknown.judgement).toMatchObject({ outcome: "not_tested" });
    expect(unknown.judgement.reason).toContain('No server function named "nothing"');
    expect(unknown.paths).toEqual([]);

    const wrongMethod = await call("GET serverfn:saveNote", 200);
    expect(wrongMethod.judgement.reason).toContain('"POST serverfn:saveNote"');

    const withBody = await call("POST serverfn:saveNote", 200, MODULE, { body: { text: "x" } } as Partial<Rule>);
    expect(withBody.judgement.reason).toContain("no input");

    const built = await call("GET serverfn:openNotes", 200, "export const openNotes = 1;");
    expect(built.judgement.outcome).toBe("not_tested");
    expect(built.judgement.reason).toContain("dev server");
    expect(built.paths).toEqual(["GET /src/lib/notes.ts"]);
  });
});
