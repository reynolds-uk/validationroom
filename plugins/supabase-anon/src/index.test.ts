import { describe, expect, it, vi } from "vitest";
import type {
  AppModel,
  PersonaClient,
  ProbeCase,
  ProbeContext,
  ProbeObservation,
  RestOptions,
  RestResult,
  Rule,
} from "@validationroom/core";
import { supabaseAnonPlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [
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
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const PRIVATE: Rule = {
  id: "profiles-private",
  type: "private",
  tables: ["public.expenses", "public.profiles"],
};

interface Call {
  persona: string;
  table: string;
  options: RestOptions | undefined;
}

function client(
  name: string,
  calls: Call[],
  rest: (table: string, options: RestOptions | undefined) => RestResult,
  role: PersonaClient["role"] = "authenticated",
): PersonaClient {
  return {
    name,
    userId: name === "anon" ? "" : `user-${name.slice(-1)}`,
    role,
    rest(table, options) {
      calls.push({ persona: name, table, options });
      return Promise.resolve(rest(table, options));
    },
    storage: {
      download: vi.fn(async () => ({ status: 200, body: "" })),
      downloadPublic: vi.fn(async () => ({ status: 200, body: "" })),
      list: vi.fn(async () => ({ status: 200, body: [] })),
      upload: vi.fn(async () => ({ status: 200, body: {} })),
      remove: vi.fn(async () => ({ status: 200, body: {} })),
    },
  };
}

function contextWith(readerBody: unknown, anonResult: RestResult) {
  const calls: Call[] = [];
  const context: ProbeContext = {
    personas: {
      vr_a: client("vr_a", calls, () => ({ status: 200, body: readerBody })),
      vr_b: client("vr_b", calls, () => ({ status: 200, body: [] })),
      vr_admin: client("vr_admin", calls, () => ({ status: 200, body: [] })),
    },
    anon: client("anon", calls, (_table) => anonResult, "anon"),
    http: {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => context.http,
      request: vi.fn(async () => ({ status: 200, headers: {}, body: "" })),
    },
  };
  return { context, calls };
}

function expensesCase(): ProbeCase {
  const found = supabaseAnonPlugin
    .plan(PRIVATE, MODEL, [])
    .find((probeCase) => probeCase.id === "private:public.expenses");
  if (found === undefined) {
    throw new Error("plan did not include expenses");
  }
  return found;
}

function observation(fields: Partial<ProbeObservation> = {}): ProbeObservation {
  return {
    case: "private:public.expenses",
    persona: "anon",
    operation: "select",
    request: "GET /rest/v1/expenses",
    status: 200,
    fingerprint: { type: "array", items: 0 },
    markers: [],
    count: 0,
    ...fields,
  };
}

describe("plan", () => {
  it("plans one case per table and drops duplicates", () => {
    const cases = supabaseAnonPlugin.plan(
      { ...PRIVATE, tables: ["public.expenses", "public.profiles", "public.expenses"] },
      MODEL,
      [],
    );

    expect(cases.map((probeCase) => probeCase.id)).toEqual([
      "private:public.expenses",
      "private:public.profiles",
    ]);
  });

  it("plans a missing table as a case that fails to test", () => {
    const cases = supabaseAnonPlugin.plan({ ...PRIVATE, tables: ["public.missing"] }, MODEL, []);

    expect(cases[0]?.id).toBe("private:public.missing");
    expect(JSON.stringify(cases[0]?.params)).toContain("is not in the app model");
  });

  it("adds signed-in readers when the rule sets signed_in", () => {
    const cases = supabaseAnonPlugin.plan(
      { ...PRIVATE, tables: ["public.expenses"], signed_in: true },
      MODEL,
      [],
    );

    expect(cases.map((probeCase) => `${probeCase.id} as ${probeCase.persona}`)).toEqual([
      "private:public.expenses as anon",
      "private:public.expenses:vr_a as vr_a",
      "private:public.expenses:vr_b as vr_b",
    ]);
  });

  it("returns no cases for another rule type", () => {
    expect(
      supabaseAnonPlugin.plan(
        {
          id: "x",
          type: "isolation",
          table: "public.expenses",
          owner: "id",
          operations: ["select"],
        },
        MODEL,
        [],
      ),
    ).toEqual([]);
  });
});

describe("run", () => {
  it("reads a seeded row as a persona, then requests it by primary key as anon", async () => {
    const { context, calls } = contextWith([{ id: "exp-1", description: "VR-run-A" }], {
      status: 200,
      body: [],
    });

    const result = await supabaseAnonPlugin.run(expensesCase(), context);

    const anonCall = calls.find((call) => call.persona === "anon");
    expect(anonCall?.options?.query).toContain("id=in.(exp-1)");
    expect(result.count).toBe(0);
  });

  it("keeps what anon actually received", async () => {
    const { context } = contextWith([{ id: "exp-1", description: "VR-run-A" }], {
      status: 200,
      body: [{ id: "exp-1", description: "VR-run-A" }],
    });

    const result = await supabaseAnonPlugin.run(expensesCase(), context);

    expect(result.count).toBe(1);
    expect(result.markers).toEqual(["VR-run-A"]);
  });

  it("fails to test when no seeded row is visible", async () => {
    const { context } = contextWith([], { status: 200, body: [] });

    const result = await supabaseAnonPlugin.run(expensesCase(), context);

    expect(result.error).toContain("No seeded row was found");
  });

  it("fails to test when the reader cannot list the table", async () => {
    const { context } = contextWith({ message: "denied" }, { status: 200, body: [] });

    const result = await supabaseAnonPlugin.run(expensesCase(), context);

    expect(result.status).toBeNull();
    expect(result.error).toBeDefined();
  });
});

describe("judge", () => {
  it("proves a leak when anon read a row", () => {
    const judgement = supabaseAnonPlugin.judge(PRIVATE, [
      observation({ count: 1, markers: ["VR-run-A"] }),
    ]);

    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.evidence_case).toBe("private:public.expenses");
  });

  it("does not reproduce when anon was denied or shown nothing", () => {
    const judgement = supabaseAnonPlugin.judge(PRIVATE, [
      observation({ status: 200, count: 0 }),
      observation({ status: 401, count: 0 }),
    ]);

    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("marks an errored probe as not_tested", () => {
    const judgement = supabaseAnonPlugin.judge(PRIVATE, [
      observation({ status: null, error: "connection refused" }),
    ]);

    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("connection refused");
  });

  it("does not test an empty observation list", () => {
    expect(supabaseAnonPlugin.judge(PRIVATE, []).outcome).toBe("not_tested");
  });

  it("only judges private rules", () => {
    expect(supabaseAnonPlugin.judge({ ...PRIVATE, type: "isolation" } as Rule, []).outcome).toBe(
      "not_tested",
    );
  });

  it("targets the run's own seeded ids without reading the table first", async () => {
    // A server-only table: signed-in users can read nothing, so the old way found no row.
    const { context, calls } = contextWith([], { status: 200, body: [] });
    const seeded = {
      ...context,
      seeded: [
        { table: "public.expenses", column: "id", value: "exp-1", persona: "vr_a" },
        { table: "public.expenses", column: "id", value: "exp-2", persona: "vr_b" },
        { table: "public.profiles", column: "id", value: "pro-1", persona: "vr_a" },
      ],
    };

    const result = await supabaseAnonPlugin.run(expensesCase(), seeded);

    expect(calls.map((call) => call.persona)).toEqual(["anon"]);
    expect(calls[0]?.options?.query).toContain("id=in.(exp-1,exp-2)");
    expect(result.error).toBeUndefined();
    expect(result.count).toBe(0);
  });

  it("asks as the signed-in test user for a signed_in case", async () => {
    const { context, calls } = contextWith([], { status: 200, body: [] });
    const probeCase = supabaseAnonPlugin
      .plan({ ...PRIVATE, tables: ["public.expenses"], signed_in: true }, MODEL, [])
      .find((candidate) => candidate.persona === "vr_b");
    if (probeCase === undefined) {
      throw new Error("no vr_b case");
    }

    await supabaseAnonPlugin.run(probeCase, {
      ...context,
      seeded: [{ table: "public.expenses", column: "id", value: "exp-1" }],
    });

    expect(calls.map((call) => call.persona)).toEqual(["vr_b"]);
  });
});

describe("judge signed-in reads", () => {
  it("fails the rule when a signed-in test user reads a seeded row", () => {
    const judgement = supabaseAnonPlugin.judge(
      { ...PRIVATE, signed_in: true },
      [
        observation(),
        observation({
          case: "private:public.expenses:vr_a",
          persona: "vr_a",
          count: 2,
          request: "GET /rest/v1/expenses?id=in.(<seeded>)",
        }),
      ],
    );

    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("A signed-in test user (vr_a) read 2 seeded row(s)");
  });
});


describe("views", () => {
  const WITH_VIEWS: AppModel = {
    ...MODEL,
    views: [
      {
        schema: "public",
        name: "totals",
        security_invoker: false,
        anon_can_select: true,
        authenticated_can_select: true,
        base_tables: ["public.expenses"],
      },
      {
        schema: "public",
        name: "mine",
        security_invoker: true,
        anon_can_select: true,
        authenticated_can_select: true,
        base_tables: ["public.expenses"],
      },
    ],
  };
  const RULE: Rule = { id: "views", type: "private", tables: ["public.totals"], signed_in: true };

  it("plans a read of the view for a visitor and each signed-in reader", () => {
    const cases = supabaseAnonPlugin.plan(RULE, WITH_VIEWS, []);
    expect(cases.map((probeCase) => probeCase.id)).toEqual([
      "private-view:owner:public.totals:anon",
      "private-view:owner:public.totals:vr_a",
      "private-view:owner:public.totals:vr_b",
    ]);
    const caller = supabaseAnonPlugin.plan({ ...RULE, tables: ["public.mine"], signed_in: false }, WITH_VIEWS, []);
    expect(caller.map((probeCase) => probeCase.id)).toEqual(["private-view:caller:public.mine:anon"]);
  });

  it("asks for one row and keeps nothing from it", async () => {
    const [first] = supabaseAnonPlugin.plan(RULE, WITH_VIEWS, []);
    const { context, calls } = contextWith([], { status: 200, body: [{ user_id: "real", n: 3 }] });
    const seen = await supabaseAnonPlugin.run(first as ProbeCase, context);
    expect(calls[0]?.options?.query).toBe("select=*&limit=1");
    expect(seen.count).toBe(1);
    expect(JSON.stringify(seen)).not.toContain("real");
  });

  it("fails when a row comes out, and can't tell when an owner's-rights view shows none", () => {
    const leak = observation({ case: "private-view:owner:public.totals:anon", count: 1 });
    expect(supabaseAnonPlugin.judge(RULE, [leak]).detail).toContain(
      "The anon key read a row from the view public.totals",
    );
    const quiet = observation({ case: "private-view:owner:public.busy:anon", count: 0 });
    expect(supabaseAnonPlugin.judge(RULE, [leak, quiet]).detail).toContain(
      "public.busy is open in the same way",
    );
    const empty = observation({ case: "private-view:owner:public.totals:anon", count: 0 });
    const judged = supabaseAnonPlugin.judge(RULE, [empty]);
    expect(judged.outcome).toBe("not_tested");
    expect(judged.reason).toContain("runs with its owner's rights");
  });

  it("holds when the view refuses, or runs with the caller's rights and shows nothing", () => {
    const refused = observation({ case: "private-view:owner:public.totals:anon", status: 401 });
    expect(supabaseAnonPlugin.judge(RULE, [refused]).outcome).toBe("not_reproduced");
    const caller = observation({ case: "private-view:caller:public.mine:anon", count: 0 });
    expect(supabaseAnonPlugin.judge(RULE, [caller]).outcome).toBe("not_reproduced");
  });
});
