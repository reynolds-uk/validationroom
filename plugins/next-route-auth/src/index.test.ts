import { describe, expect, it, vi } from "vitest";
import type {
  AppModel,
  PersonaClient,
  ProbeCase,
  ProbeContext,
  ProbeObservation,
  Rule,
} from "@validationroom/core";
import { nextRouteAuthPlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [
    {
      schema: "public",
      name: "profiles",
      rls_enabled: true,
      policies: [],
      columns: [
        { name: "id", data_type: "uuid", nullable: false, is_primary_key: true },
        { name: "display_name", data_type: "text", nullable: false },
      ],
    },
    {
      schema: "public",
      name: "expenses",
      rls_enabled: true,
      policies: [],
      columns: [
        { name: "id", data_type: "uuid", nullable: false, is_primary_key: true },
        { name: "description", data_type: "text", nullable: false },
      ],
    },
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const RULE: Rule = {
  id: "api-requires-login",
  type: "route_auth",
  routes: ["POST /api/expenses", "GET /api/expenses/*"],
};

interface RequestCall {
  persona: string;
  method: string | undefined;
  path: string;
  body: string | undefined;
}

function persona(name: string, rows: unknown[]): PersonaClient {
  return {
    name,
    userId: `user-${name}`,
    role: "authenticated",
    rest: vi.fn(async () => ({ status: 200, body: rows })),
    storage: {
      download: vi.fn(async () => ({ status: 200, body: "" })),
      downloadPublic: vi.fn(async () => ({ status: 200, body: "" })),
      list: vi.fn(async () => ({ status: 200, body: [] })),
      upload: vi.fn(async () => ({ status: 200, body: {} })),
      remove: vi.fn(async () => ({ status: 200, body: {} })),
    },
  };
}

function contextWith(statuses: Record<string, number>, rows: unknown[] = []) {
  const calls: RequestCall[] = [];

  const makeHttp = (personaName: string): ProbeContext["http"] => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (next) => makeHttp(next),
    request: vi.fn(async (input) => {
      calls.push({
        persona: personaName,
        method: input.method,
        path: input.path,
        body: input.body,
      });
      return {
        status: statuses[personaName] ?? 200,
        headers: {},
        body: JSON.stringify({ ok: true }),
      };
    }),
  });

  const root = makeHttp("anon");

  const context: ProbeContext = {
    personas: {
      vr_a: persona("vr_a", rows),
      vr_b: persona("vr_b", []),
      vr_admin: persona("vr_admin", []),
    },
    anon: { ...persona("anon", []), role: "anon", userId: "" },
    http: root,
  };

  return { context, calls };
}

function seedCase(id: string): ProbeCase {
  const found = nextRouteAuthPlugin.plan(RULE, MODEL, []).find((probeCase) => probeCase.id === id);
  if (found === undefined) {
    throw new Error(`plan did not include ${id}`);
  }
  return found;
}

function observation(
  personaName: string,
  status: number | null,
  fields: Partial<ProbeObservation> = {},
): ProbeObservation {
  return {
    case: `route:GET:/api/expenses/*:${personaName}`,
    persona: personaName,
    operation: "GET",
    request: "GET /api/expenses/<seeded>",
    status,
    fingerprint: { type: "object", fields: ["ok"] },
    markers: [],
    count: 1,
    ...fields,
  };
}

describe("plan", () => {
  it("declares both the app and the PostgREST target it reads ids from", () => {
    expect(nextRouteAuthPlugin.permissions.targets).toEqual(["app-http", "supabase-rest"]);
  });

  it("calls each route as anon and as each persona", () => {
    const cases = nextRouteAuthPlugin.plan(RULE, MODEL, []);

    expect(cases).toHaveLength(8);
    expect(cases.map((probeCase) => probeCase.persona)).toEqual([
      "anon",
      "vr_a",
      "vr_b",
      "vr_admin",
      "anon",
      "vr_a",
      "vr_b",
      "vr_admin",
    ]);
  });

  it("looks for the seeded id in the table the route names", () => {
    const cases = nextRouteAuthPlugin.plan(RULE, MODEL, []);
    const detail = cases.find((probeCase) => probeCase.id === "route:GET:/api/expenses/*:anon");

    expect(JSON.stringify(detail?.params)).toContain('"name":"expenses"');
    expect(JSON.stringify(detail?.params)).not.toContain('"name":"profiles"');
  });

  it("marks a malformed route", () => {
    const cases = nextRouteAuthPlugin.plan({ ...RULE, routes: ["no-method-here"] }, MODEL, []);

    expect(cases[0]?.params).toMatchObject({ problem: expect.stringContaining("not written as") });
  });

  it("returns no cases for another rule type", () => {
    expect(
      nextRouteAuthPlugin.plan(
        { id: "x", type: "private", tables: ["public.expenses"] },
        MODEL,
        [],
      ),
    ).toEqual([]);
  });
});

describe("run", () => {
  it("replaces the dynamic segment with a seeded id and sends a persona session", async () => {
    const { context, calls } = contextWith({ anon: 401, vr_a: 200 }, [
      { id: "exp-1", description: "VR-run-A" },
    ]);

    await nextRouteAuthPlugin.run(seedCase("route:GET:/api/expenses/*:vr_a"), context);

    const call = calls.find((entry) => entry.persona === "vr_a");
    expect(call?.path).toBe("/api/expenses/exp-1");
    expect(call?.method).toBe("GET");
  });

  it("sends an empty JSON body for a method that takes one", async () => {
    const { context, calls } = contextWith({ anon: 401 });

    await nextRouteAuthPlugin.run(seedCase("route:POST:/api/expenses:anon"), context);

    const call = calls[0];
    expect(call?.method).toBe("POST");
    expect(call?.body).toBe("{}");
  });

  it("fails to test when no seeded id is found", async () => {
    const { context } = contextWith({}, []);

    const result = await nextRouteAuthPlugin.run(
      seedCase("route:GET:/api/expenses/*:anon"),
      context,
    );

    expect(result.status).toBeNull();
    expect(result.error).toContain("No seeded row id");
  });

  it("fails to test a malformed route before calling the app", async () => {
    const { context, calls } = contextWith({});
    const malformed = nextRouteAuthPlugin.plan({ ...RULE, routes: ["bad"] }, MODEL, [])[0];

    const result = await nextRouteAuthPlugin.run(malformed as ProbeCase, context);

    expect(result.error).toBeDefined();
    expect(calls).toHaveLength(0);
  });
});

describe("run with no test users", () => {
  it("puts a made-up id where a route has a dynamic segment", async () => {
    const calls: string[] = [];
    const http: ProbeContext["http"] = {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => http,
      request: async (input) => {
        calls.push(input.path);
        return { status: 401, headers: {}, body: "{}" };
      },
    };
    const context = { personas: {}, anon: {}, http } as unknown as ProbeContext;
    const rule: Rule = { id: "r", type: "route_auth", routes: ["GET /api/notes/*"] };
    const anon = nextRouteAuthPlugin.plan(rule, MODEL, []).find((probeCase) => probeCase.persona === "anon");
    const seen = await nextRouteAuthPlugin.run(anon as ProbeCase, context);
    expect(calls).toEqual(["/api/notes/validationroom"]);
    expect(seen.request).toBe("GET /api/notes/<id>");
  });
});

describe("judge", () => {
  it("proves a bypass when anon gets a successful answer", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [
      observation("anon", 200),
      observation("vr_a", 200),
    ]);

    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.evidence_case).toBe("route:GET:/api/expenses/*:anon");
  });

  it("treats a 404 for a row the run made as an answer, because the route hid the row but still ran", () => {
    const seeded = observation("anon", 404, { request: "GET /api/expenses/<seeded>" });
    expect(nextRouteAuthPlugin.judge(RULE, [seeded]).outcome).toBe("proven_fail");
  });

  it("can't tell from a 404 for a made-up id, or from a complaint about the input", () => {
    for (const status of [400, 404, 422, 429, 500]) {
      const judged = nextRouteAuthPlugin.judge(RULE, [
        observation("anon", 401, { request: "GET /api/notes" }),
        observation("anon", status, { request: "GET /api/notes/<id>" }),
      ]);
      expect(judged.outcome, String(status)).toBe("not_tested");
      expect(judged.reason).toContain(`GET /api/notes/<id> answered HTTP ${status}`);
      expect(judged.reason).toContain("The other route refused.");
    }
  });

  it("holds when the visitor is sent to sign in", () => {
    for (const status of [302, 307]) {
      expect(nextRouteAuthPlugin.judge(RULE, [observation("anon", status)]).outcome).toBe("not_reproduced");
    }
  });

  it("does not reproduce when anon was refused", () => {
    for (const status of [401, 403]) {
      expect(nextRouteAuthPlugin.judge(RULE, [observation("anon", status)]).outcome).toBe(
        "not_reproduced",
      );
    }
  });

  it("does not treat 405 as a bypass, because the contract named the wrong method", () => {
    expect(nextRouteAuthPlugin.judge(RULE, [observation("anon", 405)]).outcome).toBe("not_tested");
  });

  it("marks an errored anon probe as not_tested", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [
      observation("anon", null, { error: "timeout" }),
    ]);

    expect(judgement.outcome).toBe("not_tested");
  });

  it("does not call a single-page app's shell a bypass, because it is the same for everyone", () => {
    const shell = "<!doctype html><html><body><div id=root></div></body></html>";
    const judgement = nextRouteAuthPlugin.judge(
      { ...RULE, routes: ["GET /dashboard"] },
      [observation("anon", 200, { request: "GET /dashboard", body: shell })],
    );
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("loads its data after sign-in");
  });

  it("does not call a web page from an API route a bypass either, and says so", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [
      observation("anon", 200, { request: "GET /api/notes", body: "<html><body></body></html>" }),
    ]);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("web page, not data");
  });

  it("still proves a bypass when a page holds a seed marker", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [
      observation("anon", 200, { body: "<html>VR-run-1</html>", markers: ["VR-run-1"] }),
    ]);
    expect(judgement.outcome).toBe("proven_fail");
  });

  it("proves a bypass when one route answered with data even if another gave a shell", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [
      observation("anon", 200, { case: "route:GET:/:anon", request: "GET /", body: "<!doctype html><html></html>" }),
      observation("anon", 200, { case: "route:GET:/api/x:anon", request: "GET /api/x", body: { rows: [1] } }),
    ]);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.evidence_case).toBe("route:GET:/api/x:anon");
  });

  it("does not test when no anon case ran", () => {
    const judgement = nextRouteAuthPlugin.judge(RULE, [observation("vr_a", 200)]);

    expect(judgement.outcome).toBe("not_tested");
  });

  it("only judges route_auth rules", () => {
    expect(
      nextRouteAuthPlugin.judge({ ...RULE, type: "private", tables: ["x"] } as Rule, []).outcome,
    ).toBe("not_tested");
  });
});
