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
import { sameValue, supabaseIsolationPlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [
    {
      schema: "public",
      name: "profiles",
      rls_enabled: true,
      policies: [],
      columns: [
        {
          name: "id",
          data_type: "uuid",
          nullable: false,
          is_primary_key: true,
          foreign_key: { table: "auth.users", column: "id" },
        },
        { name: "display_name", data_type: "text", nullable: false },
      ],
    },
    {
      schema: "public",
      name: "expenses",
      rls_enabled: true,
      policies: [],
      columns: [
        {
          name: "id",
          data_type: "uuid",
          nullable: false,
          is_primary_key: true,
          default: "gen_random_uuid()",
        },
        {
          name: "user_id",
          data_type: "uuid",
          nullable: false,
          foreign_key: { table: "auth.users", column: "id" },
        },
        { name: "amount", data_type: "numeric(10,2)", nullable: false },
        { name: "description", data_type: "text", nullable: false },
      ],
    },
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const ISOLATION: Rule = {
  id: "expenses-owner-only",
  type: "isolation",
  table: "public.expenses",
  owner: "user_id",
  operations: ["select", "update", "delete"],
};

const ROLE_ACCESS: Rule = {
  id: "expenses-admin-read",
  type: "role_access",
  table: "public.expenses",
  role: "admin",
  operations: ["select"],
};

interface RestCall {
  persona: string;
  table: string;
  options: RestOptions | undefined;
}

function fakeClient(
  name: string,
  userId: string,
  calls: RestCall[],
  rest: (table: string, options: RestOptions | undefined) => RestResult,
  role: PersonaClient["role"] = "authenticated",
): PersonaClient {
  const storage = {
    download: vi.fn(async () => ({ status: 200, body: "" })),
    downloadPublic: vi.fn(async () => ({ status: 200, body: "" })),
    list: vi.fn(async () => ({ status: 200, body: [] })),
    upload: vi.fn(async () => ({ status: 200, body: {} })),
    remove: vi.fn(async () => ({ status: 200, body: {} })),
  };

  return {
    name,
    userId,
    role,
    rest(table, options) {
      calls.push({ persona: name, table, options });
      return Promise.resolve(rest(table, options));
    },
    storage,
  };
}

function contextWith(actorBody: unknown, targetBody: unknown) {
  const calls: RestCall[] = [];
  const clients: Record<string, PersonaClient> = {
    vr_a: fakeClient("vr_a", "user-a", calls, () => ({ status: 200, body: actorBody })),
    vr_b: fakeClient("vr_b", "user-b", calls, () => ({ status: 200, body: targetBody })),
    vr_admin: fakeClient("vr_admin", "user-admin", calls, () => ({ status: 200, body: [] })),
  };

  const context: ProbeContext = {
    personas: clients,
    anon: fakeClient("anon", "", calls, () => ({ status: 401, body: { message: "no" } }), "anon"),
    http: {
      baseUrl: "http://127.0.0.1:3000/",
      as: () => context.http,
      request: vi.fn(async () => ({ status: 200, headers: {}, body: "" })),
    },
  };

  return { context, calls };
}

function seedCase(operation: "select" | "update" | "delete"): ProbeCase {
  return supabaseIsolationPlugin
    .plan(ISOLATION, MODEL, [])
    .find((probeCase) => probeCase.id === `isolation:${operation}:vr_a->vr_b`) as ProbeCase;
}

function observation(operation: string, fields: Partial<ProbeObservation> = {}): ProbeObservation {
  return {
    case: `isolation:${operation}:vr_a->vr_b`,
    persona: "vr_a",
    operation,
    request: "GET /rest/v1/expenses",
    status: 200,
    fingerprint: { type: "array", items: 0 },
    markers: [],
    count: 0,
    ...fields,
  };
}

describe("plan", () => {
  it("covers every operation, actor and other target", () => {
    const cases = supabaseIsolationPlugin.plan(ISOLATION, MODEL, []);

    expect(cases).toHaveLength(12);
    expect(cases[0]?.id).toBe("isolation:select:vr_a->vr_b");
    expect(cases.some((probeCase) => probeCase.id === "isolation:delete:vr_a->vr_admin")).toBe(true);
    // Staff who may see everything aren't a fault, so the admin is never the one trying.
    expect(cases.some((probeCase) => probeCase.persona === "vr_admin")).toBe(false);
  });

  it("plans a missing table as a case that fails to test", () => {
    const cases = supabaseIsolationPlugin.plan(
      { ...ISOLATION, table: "public.missing" },
      MODEL,
      [],
    );

    expect(cases.length).toBeGreaterThan(0);
    expect(JSON.stringify(cases[0]?.params)).toContain("is not in the app model");
  });

  it("runs the admin persona for a role_access rule", () => {
    const cases = supabaseIsolationPlugin.plan(ROLE_ACCESS, MODEL, []);

    expect(cases).toHaveLength(2);
    expect(cases.map((probeCase) => probeCase.persona)).toEqual(["vr_admin", "vr_admin"]);
    expect(cases.map((probeCase) => probeCase.id)).toEqual([
      "role_access:select:vr_admin->vr_a",
      "role_access:select:vr_admin->vr_b",
    ]);
  });

  it("returns no cases for a rule type it does not handle", () => {
    expect(
      supabaseIsolationPlugin.plan(
        { id: "p", type: "private", tables: ["public.profiles"] },
        MODEL,
        [],
      ),
    ).toEqual([]);
  });
});

describe("run", () => {
  it("reads the target row by the target's user id, not their persona name", async () => {
    const { context, calls } = contextWith(
      [{ id: "exp-1", description: "VR-run-B" }],
      [{ id: "exp-1", description: "VR-run-B" }],
    );

    const result = await supabaseIsolationPlugin.run(seedCase("select"), context);

    const targetCall = calls.find((call) => call.persona === "vr_b");
    const actorCall = calls.find((call) => call.persona === "vr_a");
    expect(targetCall?.options?.query).toContain("user_id=eq.user-b");
    expect(actorCall?.options?.query).toContain("user_id=eq.user-b");
    expect(JSON.stringify(calls)).not.toContain("eq.vr_b");
    expect(result.count).toBe(1);
    expect(result.markers).toEqual(["VR-run-B"]);
  });

  it("reports a clean read as empty", async () => {
    const { context } = contextWith([], [{ id: "exp-1" }]);

    const result = await supabaseIsolationPlugin.run(seedCase("select"), context);

    expect(result.status).toBe(200);
    expect(result.count).toBe(0);
  });

  it("fails to test when the seeded target row cannot be read", async () => {
    const { context } = contextWith([], { message: "denied" });
    const result = await supabaseIsolationPlugin.run(seedCase("select"), context);

    expect(result.error).toContain("couldn't read back its own test row");
  });
});

describe("what the probe used to miss", () => {
  const insertRule: Rule = { ...ISOLATION, type: "isolation", operations: ["insert"] } as Rule;
  const insertCase = () => supabaseIsolationPlugin.plan(insertRule, MODEL, [])[0] as ProbeCase;
  const answering = (actor: RestResult) => {
    const { context, calls } = contextWith([], []);
    context.personas["vr_a"] = fakeClient("vr_a", "user-a", calls, () => actor);
    return { context, calls };
  };

  it("counts a table nobody can read as held, when the row is known to be there", async () => {
    const { context } = contextWith([], { message: "denied" });
    const seeded = [{ table: "public.expenses", column: "id", value: "exp-b", persona: "vr_b" }];
    const result = await supabaseIsolationPlugin.run(seedCase("select"), { ...context, seeded });
    expect(result.error).toBeUndefined();
    expect(result.count).toBe(0);
  });

  it("takes no right to the table for an answer about changing and deleting too, and nothing vaguer", async () => {
    const seeded = [{ table: "public.expenses", column: "id", value: "exp-b", persona: "vr_b" }];
    const answer = async (operation: "update" | "delete", actor: RestResult) => {
      const { context, calls } = contextWith([], { message: "denied" });
      context.personas["vr_a"] = fakeClient("vr_a", "user-a", calls, () => actor);
      return supabaseIsolationPlugin.run(seedCase(operation), { ...context, seeded });
    };
    const denied = { status: 403, body: { code: "42501", message: "permission denied for table expenses" } };
    expect(await answer("update", denied)).toMatchObject({ effect: "none" });
    expect((await answer("delete", denied)).error).toBeUndefined();
    // The answer lists the rows that were touched, and there were none.
    expect(await answer("update", { status: 200, body: [] })).toMatchObject({ effect: "none" });
    expect((await answer("update", { status: 200, body: undefined })).error).toContain("couldn't read back");
    expect((await answer("update", { status: 403, body: { code: "42501", message: "new row violates row-level security policy" } })).error).toBeDefined();
    expect(await answer("delete", { status: 200, body: [{ id: "exp-b" }] })).toMatchObject({ effect: "deleted" });
  });

  it("sees a row that its sender can't read back, and has it removed", async () => {
    const { context, calls } = answering({ status: 201, body: undefined });
    const repair = { remove: vi.fn(async () => 1), restore: vi.fn(async () => undefined) };
    const result = await supabaseIsolationPlugin.run(insertCase(), { ...context, repair });
    expect(result.effect).toBe("created");
    expect(calls.find((call) => call.options?.method === "POST")?.options?.prefer).toBe("return=minimal");
    expect(repair.remove).toHaveBeenCalledWith("expenses", expect.objectContaining({ user_id: "user-b" }));
  });

  it("can't tell when the database refused the value and not the sender", async () => {
    const shape = await supabaseIsolationPlugin.run(insertCase(), answering({ status: 400, body: { code: "23514" } }).context);
    expect(shape.error).toContain("couldn't be told either way");
    const refused = await supabaseIsolationPlugin.run(insertCase(), answering({ status: 403, body: { code: "42501" } }).context);
    expect(refused).toMatchObject({ effect: "none" });
    expect(refused.error).toBeUndefined();
  });
});

describe("judge", () => {
  it("proves a select leak", () => {
    const judgement = supabaseIsolationPlugin.judge(ISOLATION, [
      observation("select", { count: 1, markers: ["VR-run-B"] }),
    ]);

    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.evidence_case).toBe("isolation:select:vr_a->vr_b");
  });

  it("proves an update or delete leak", () => {
    expect(
      supabaseIsolationPlugin.judge(ISOLATION, [observation("update", { effect: "changed" })])
        .outcome,
    ).toBe("proven_fail");
    expect(
      supabaseIsolationPlugin.judge(ISOLATION, [observation("delete", { effect: "deleted" })])
        .outcome,
    ).toBe("proven_fail");
  });

  it("does not reproduce when every probe was denied", () => {
    const judgement = supabaseIsolationPlugin.judge(ISOLATION, [
      observation("select", { status: 200, count: 0 }),
      observation("update", { status: 204, effect: "none" }),
      observation("delete", { status: 204, effect: "none" }),
    ]);

    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("marks a probe that could not run as not_tested", () => {
    const judgement = supabaseIsolationPlugin.judge(ISOLATION, [
      observation("select", { status: null, error: "no response" }),
    ]);

    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("no response");
  });

  it("proves a role_access rule fails when the admin is denied", () => {
    const judgement = supabaseIsolationPlugin.judge(ROLE_ACCESS, [
      observation("select", { count: 0 }),
    ]);

    expect(judgement.outcome).toBe("proven_fail");
  });

  it("does not reproduce a role_access rule when the admin sees the row", () => {
    const judgement = supabaseIsolationPlugin.judge(ROLE_ACCESS, [
      observation("select", { count: 1 }),
    ]);

    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("marks a role_access probe error as not_tested", () => {
    const judgement = supabaseIsolationPlugin.judge(ROLE_ACCESS, [
      observation("select", { status: null, error: "timeout" }),
    ]);

    expect(judgement.outcome).toBe("not_tested");
  });

  it("does not test an empty observation list", () => {
    expect(supabaseIsolationPlugin.judge(ISOLATION, []).outcome).toBe("not_tested");
  });
});

describe("the column an update probe changes", () => {
  const timestampsOnly: AppModel = {
    ...MODEL,
    tables: [
      {
        schema: "public",
        name: "wishlist",
        rls_enabled: true,
        policies: [],
        columns: [
          { name: "id", data_type: "uuid", nullable: false, is_primary_key: true, default: "gen_random_uuid()" },
          { name: "user_id", data_type: "uuid", nullable: false, foreign_key: { table: "auth.users", column: "id" } },
          { name: "product_id", data_type: "uuid", nullable: false, foreign_key: { table: "public.products", column: "id" } },
          { name: "position", data_type: "integer", nullable: false, default: "nextval('wishlist_position_seq'::regclass)" },
          { name: "created_at", data_type: "timestamp with time zone", nullable: false, default: "now()" },
        ],
      },
      {
        schema: "public",
        name: "user_roles",
        rls_enabled: true,
        policies: [],
        columns: [
          { name: "id", data_type: "uuid", nullable: false, is_primary_key: true, default: "gen_random_uuid()" },
          { name: "user_id", data_type: "uuid", nullable: false, foreign_key: { table: "auth.users", column: "id" } },
          { name: "role", data_type: "app_role", nullable: false, enum_values: ["admin", "moderator", "user"] },
        ],
      },
    ],
  };
  const rule = (table: string): Rule => ({
    id: `${table}-owner-only`,
    type: "isolation",
    table: `public.${table}`,
    owner: "user_id",
    operations: ["update"],
  });
  const updateCase = (table: string) =>
    supabaseIsolationPlugin
      .plan(rule(table), timestampsOnly, [])
      .find((probeCase) => probeCase.id === "isolation:update:vr_a->vr_b") as ProbeCase;
  const planOf = (table: string) =>
    (updateCase(table).params as { table: Record<string, unknown> }).table;

  it("uses a timestamp the database fills in when nothing else can change, but not a sequence", () => {
    expect(planOf("wishlist")).toMatchObject({
      writableColumn: "created_at",
      writableValue: "2001-02-03T00:00:00.000Z",
      writableIsTime: true,
    });
    expect(planOf("wishlist")["updateProblem"]).toBeUndefined();
  });

  it("writes an enum's labels", () => {
    expect(planOf("user_roles")).toMatchObject({
      writableColumn: "role",
      writableValue: "user",
      writableAlternative: "admin",
    });
  });

  /** A target row that the actor's PATCH changes when leak is true; the store formats times like Postgres. */
  function store(initial: Record<string, unknown>, leak: boolean) {
    const row = { ...initial };
    const calls: RestCall[] = [];
    const rest = (persona: string) => (_table: string, options: RestOptions | undefined): RestResult => {
      if (options?.method === "PATCH") {
        if (persona === "vr_b" || leak) {
          for (const [key, value] of Object.entries((options.body ?? {}) as Record<string, unknown>)) {
            row[key] =
              typeof value === "string" && /T00:00:00\.000Z$/.test(value)
                ? value.replace(".000Z", "+00:00")
                : value;
          }
        }
        return { status: 200, body: leak ? [row] : [] };
      }
      return { status: 200, body: [{ ...row }] };
    };
    const clients: Record<string, PersonaClient> = {
      vr_a: fakeClient("vr_a", "user-a", calls, rest("vr_a")),
      vr_b: fakeClient("vr_b", "user-b", calls, rest("vr_b")),
    };
    const context = {
      personas: clients,
      anon: clients["vr_a"],
      http: { baseUrl: "", as: () => undefined, request: vi.fn() },
    } as unknown as ProbeContext;
    return { context, calls, row };
  }

  it("sees a change to a timestamp, however Postgres formats it", async () => {
    const { context } = store({ id: "w-1", user_id: "user-b", created_at: "2026-12-13T10:00:00+00:00" }, true);
    const result = await supabaseIsolationPlugin.run(updateCase("wishlist"), context);
    expect(result.effect).toBe("changed");
  });

  it("writes the other label when the row already holds the probe's", async () => {
    const leaked = store({ id: "r-1", user_id: "user-b", role: "user" }, true);
    const result = await supabaseIsolationPlugin.run(updateCase("user_roles"), leaked.context);
    expect(result.effect).toBe("changed");
    const patch = leaked.calls.find((call) => call.persona === "vr_a" && call.options?.method === "PATCH");
    expect(patch?.options?.body).toEqual({ role: "admin" });

    const refused = store({ id: "r-1", user_id: "user-b", role: "user" }, false);
    const held = await supabaseIsolationPlugin.run(updateCase("user_roles"), refused.context);
    expect(held.effect).toBe("none");
  });
});

describe("sameValue", () => {
  it("compares instants as instants and the rest as text", () => {
    expect(sameValue("2001-02-03T00:00:00+00:00", "2001-02-03T00:00:00.000Z", true)).toBe(true);
    expect(sameValue("2001-02-03", "2001-02-03T00:00:00.000Z", true)).toBe(true);
    expect(sameValue("2001-02-04", "2001-02-03T00:00:00.000Z", true)).toBe(false);
    expect(sameValue(7, "7", false)).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1 }, false)).toBe(true);
    expect(sameValue(null, undefined, false)).toBe(true);
    expect(sameValue(null, "x", false)).toBe(false);
  });
});
