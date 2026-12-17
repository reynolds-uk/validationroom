import { describe, expect, it, vi } from "vitest";
import type { ProbeContext } from "../context.js";
import { ScopeError } from "../context.js";
import type { AppModel } from "../types/app-model.js";
import type { Contract, Rule } from "../types/contract.js";
import { makeObservation } from "./observation.js";
import {
  manifestDigest,
  NO_SUPABASE_REASON,
  ONE_USER_REASON,
  OWNERSHIP_NEEDS_APP_SIGN_IN,
  OWNERSHIP_NEEDS_AUTH_BLOCK,
  ruleIsAboutOtherUsers,
  ruleNeedsSupabase,
  runProbes,
} from "./runner.js";
import type { ProbeCase, ProbeObservation, ProbePlugin, RuleJudgement } from "./types.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

function contractWith(rule: Rule): Contract {
  return { version: "0.1", app: { name: "test-app" }, rules: [rule] };
}

const ISOLATION: Rule = {
  id: "no-cross-read",
  type: "isolation",
  table: "public.expenses",
  owner: "user_id",
  operations: ["select"],
};

function fakeContext(rest = vi.fn(async () => ({ status: 200, body: [] }))): ProbeContext {
  const persona = {
    name: "vr_a",
    userId: "user-a",
    role: "authenticated" as const,
    rest,
    storage: {
      download: vi.fn(async () => ({ status: 200, body: "" })),
      downloadPublic: vi.fn(async () => ({ status: 200, body: "" })),
      list: vi.fn(async () => ({ status: 200, body: [] })),
      upload: vi.fn(async () => ({ status: 200, body: {} })),
      remove: vi.fn(async () => ({ status: 200, body: {} })),
    },
  };

  const http: ProbeContext["http"] = {
    baseUrl: "http://127.0.0.1:3000/",
    as: () => http,
    request: vi.fn(async () => ({ status: 200, headers: {}, body: "" })),
  };

  return {
    personas: { vr_a: persona },
    anon: { ...persona, name: "anon", userId: "", role: "anon" },
    http,
  };
}

interface PluginOverrides {
  id?: string;
  handles?: Rule["type"][];
  targets?: ("supabase-rest" | "supabase-storage" | "app-http")[];
  needsServiceRole?: boolean;
  plan?: (rule: Rule) => ProbeCase[];
  run?: (probeCase: ProbeCase, context: ProbeContext) => Promise<ProbeObservation>;
  judge?: (rule: Rule, observations: ProbeObservation[]) => RuleJudgement;
}

function plugin(overrides: PluginOverrides = {}): ProbePlugin {
  const probeCase: ProbeCase = {
    id: "case-1",
    rule: ISOLATION.id,
    persona: "vr_a",
    description: "vr_a reads vr_b's row",
  };

  return {
    id: overrides.id ?? "vr/test",
    version: "0.1.0",
    handles: overrides.handles ?? ["isolation"],
    permissions: {
      targets: overrides.targets ?? ["supabase-rest"],
      needsServiceRole: overrides.needsServiceRole ?? false,
    },
    plan: overrides.plan ?? (() => [probeCase]),
    run:
      overrides.run ??
      (async (planned) =>
        makeObservation({
          probeCase: planned,
          operation: "select",
          request: "GET /rest/v1/expenses",
          status: 200,
          body: [{ user_id: "VR-run-A", email: "alice@example.test" }],
        })),
    judge: overrides.judge ?? (() => ({ outcome: "not_reproduced" })),
  };
}

describe("runProbes", () => {
  it("reports a rule on a table the seed step skipped as not_tested, without running it", async () => {
    const run = vi.fn();
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ run })],
      skippedTables: { "public.expenses": "a check constraint rejected the row" },
    });

    expect(run).not.toHaveBeenCalled();
    expect(result.results).toEqual([
      {
        rule: "no-cross-read",
        outcome: "not_tested",
        reason:
          "Couldn't create test rows in public.expenses: a check constraint rejected the row",
      },
    ]);
  });

  it("gives a rule with no handler a not_tested outcome", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [],
    });

    expect(result.results).toEqual([
      {
        rule: "no-cross-read",
        outcome: "not_tested",
        reason: 'No probe plugin handles the "isolation" rule type.',
      },
    ]);
    expect(result.cases_planned).toBe(0);
  });

  it("turns a leak into proven_fail and links the cited evidence", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          judge: () => ({
            outcome: "proven_fail",
            detail: "vr_a read vr_b's row",
            evidence_case: "case-1",
          }),
        }),
      ],
    });

    expect(result.results).toEqual([
      {
        rule: "no-cross-read",
        outcome: "proven_fail",
        detail: "vr_a read vr_b's row",
        evidence: "ev_1",
      },
    ]);
    expect(result.evidence).toHaveLength(1);
    expect(result.cases_planned).toBe(1);
    expect(result.cases_run).toBe(1);
  });

  it("reports a crashed judge as not_tested", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          judge: () => {
            throw new Error("boom");
          },
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("The judge failed: boom");
  });

  it("refuses a judge outcome outside the allowed set", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          judge: () => ({ outcome: "passed" as never }),
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("which a probe plugin may not produce");
  });

  it("refuses evidence the plugin did not produce", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          judge: () => ({ outcome: "proven_fail", evidence_case: "made-up" }),
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("no probe case produced");
  });

  it("does not let a plugin pass a rule when a probe errored", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          run: async (probeCase) =>
            makeObservation({
              probeCase,
              operation: "select",
              request: "GET /rest/v1/expenses",
              status: null,
              error: "connection refused",
            }),
          judge: () => ({ outcome: "not_reproduced" }),
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("connection refused");
  });

  it("turns a plan that throws into not_tested", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          plan: () => {
            throw new Error("bad contract");
          },
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("could not plan probes: bad contract");
  });

  it("turns an empty plan into not_tested", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ plan: () => [] })],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("no probe cases");
  });

  it("turns duplicate case ids into not_tested", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          plan: () => [
            { id: "same", rule: ISOLATION.id, persona: "vr_a", description: "one" },
            { id: "same", rule: ISOLATION.id, persona: "vr_a", description: "two" },
          ],
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain('planned the probe case id "same" twice');
  });

  it("refuses a plugin that asks for the service role", async () => {
    await expect(
      runProbes({
        contract: contractWith(ISOLATION),
        model: MODEL,
        context: fakeContext(),
        plugins: [plugin({ needsServiceRole: true })],
      }),
    ).rejects.toThrow(/service role/);
  });

  it("refuses a plugin id that is not namespace/name", async () => {
    await expect(
      runProbes({
        contract: contractWith(ISOLATION),
        model: MODEL,
        context: fakeContext(),
        plugins: [plugin({ id: "not-namespaced" })],
      }),
    ).rejects.toThrow(/namespace\/name/);
  });

  it("blocks a target the manifest did not declare", async () => {
    const rest = vi.fn(async () => ({ status: 200, body: [] }));
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(rest),
      plugins: [
        plugin({
          targets: [],
          run: async (probeCase, context) => {
            await context.personas["vr_a"]?.rest("expenses");
            return makeObservation({
              probeCase,
              operation: "select",
              request: "GET /rest/v1/expenses",
              status: 200,
              body: [],
            });
          },
          judge: () => ({ outcome: "not_reproduced" }),
        }),
      ],
    });

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("did not declare");
    expect(rest).not.toHaveBeenCalled();
  });

  it("records a thrown ScopeError as probe evidence", async () => {
    const context = fakeContext();
    context.http.as = () => {
      throw new ScopeError('No persona named "ghost" can call the app.');
    };
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context,
      plugins: [
        plugin({
          targets: ["app-http"],
          run: async (probeCase, ctx) => {
            ctx.http.as("ghost");
            return makeObservation({
              probeCase,
              operation: "select",
              request: "GET /rest/v1/expenses",
              status: 200,
              body: [],
            });
          },
          judge: () => ({ outcome: "not_reproduced" }),
        }),
      ],
    });

    expect(result.evidence[0]?.error).toContain("No persona named");
    expect(result.results[0]?.outcome).toBe("not_tested");
  });

  it("records the plugin manifest digest", async () => {
    const one = plugin();
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [one],
    });

    expect(result.plugins).toEqual([
      { id: "vr/test", version: "0.1.0", digest: manifestDigest(one) },
    ]);
    expect(result.plugins[0]?.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("overrides a case id or persona the plugin reports wrongly", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          run: async (probeCase) => ({
            ...makeObservation({
              probeCase,
              operation: "select",
              request: "GET /rest/v1/expenses",
              status: 200,
              body: [],
            }),
            case: "wrong",
            persona: "vr_b",
          }),
        }),
      ],
    });

    expect(result.evidence[0]?.case).toBe("case-1");
    expect(result.evidence[0]?.persona).toBe("vr_a");
  });

  it("cannot let a hypothesis change the judge's outcome", async () => {
    const planned = (rule: Rule, hypotheses: { case?: Record<string, unknown> }[]): ProbeCase[] => [
      { id: "base", rule: rule.id, persona: "vr_a", description: "base case" },
      ...(hypotheses.length === 0
        ? []
        : [
            {
              id: "extra",
              rule: rule.id,
              persona: "vr_b",
              description: "extra case",
              params: hypotheses[0]?.case,
            },
          ]),
    ];
    const judge = (): RuleJudgement => ({ outcome: "not_reproduced" });
    const makePlugin = (): ProbePlugin =>
      plugin({ plan: (rule, _model, hypotheses) => planned(rule, hypotheses), judge });

    const without = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [makePlugin()],
    });
    const withHypothesis = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [makePlugin()],
      hypotheses: [
        {
          rule: ISOLATION.id,
          case: { outcome: "proven_fail", detail: "trust me", persona: "vr_b" },
        },
      ],
    });

    expect(withHypothesis.cases_planned).toBe(without.cases_planned + 1);
    expect(withHypothesis.results).toEqual(without.results);
    expect(withHypothesis.results[0]?.outcome).toBe("not_reproduced");
  });
});

describe("app-only mode", () => {
  const SUPABASE_CHECK: Rule = {
    id: "supabase-check",
    type: "check",
    as: "anon",
    request: "GET supabase:/rest/v1/expenses",
    fail_if: { status: "2xx" },
  };
  const APP_CHECK: Rule = {
    id: "app-check",
    type: "check",
    as: "anon",
    request: "GET /api/notes",
    fail_if: { status: "2xx" },
  };
  const SUPABASE_JOURNEY: Rule = {
    id: "supabase-journey",
    type: "journey",
    steps: [
      { as: "anon", request: "GET /api/notes" },
      { as: "anon", request: "GET supabase:/rest/v1/notes", fail_if: { status: "2xx" } },
    ],
  };
  const APP_JOURNEY: Rule = {
    id: "app-journey",
    type: "journey",
    steps: [{ as: "anon", request: "GET /api/notes", fail_if: { status: "2xx" } }],
  };

  it("knows which rules need a Supabase project", () => {
    expect(ruleNeedsSupabase(ISOLATION)).toBe(true);
    expect(ruleNeedsSupabase({ id: "p", type: "private", tables: ["public.a"] })).toBe(true);
    expect(ruleNeedsSupabase(SUPABASE_CHECK)).toBe(true);
    expect(ruleNeedsSupabase(SUPABASE_JOURNEY)).toBe(true);
    expect(ruleNeedsSupabase(APP_CHECK)).toBe(false);
    expect(ruleNeedsSupabase(APP_JOURNEY)).toBe(false);
    expect(ruleNeedsSupabase({ id: "r", type: "route_auth", routes: ["GET /api/notes"] })).toBe(
      false,
    );
    expect(ruleNeedsSupabase({ id: "c", type: "client_secrets" })).toBe(false);
  });

  it("marks those rules not_applicable before any plugin runs, and leaves the others to their plugins", async () => {
    const run = vi.fn((): Promise<ProbeObservation> => Promise.reject(new Error("a plugin ran")));
    const contract: Contract = {
      version: "0.1",
      app: { name: "dashboard" },
      rules: [ISOLATION, SUPABASE_CHECK, SUPABASE_JOURNEY, APP_CHECK],
    };
    const result = await runProbes({
      contract,
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["isolation", "check", "journey"], run })],
      mode: "app-only",
    });
    const byRule = Object.fromEntries(result.results.map((item) => [item.rule, item]));
    for (const id of [ISOLATION.id, "supabase-check", "supabase-journey"]) {
      expect(byRule[id]).toEqual({ rule: id, outcome: "not_applicable", reason: NO_SUPABASE_REASON });
    }
    expect(byRule["app-check"]?.outcome).not.toBe("not_applicable");
    expect(NO_SUPABASE_REASON).toBe("This app has no Supabase project.");
  });

  it("runs every rule as normal in supabase mode", async () => {
    const result = await runProbes({
      contract: contractWith(ISOLATION),
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin()],
      mode: "supabase",
    });
    expect(result.results[0]?.outcome).not.toBe("not_applicable");
  });

  it("runs only the anonymous cases when there are any, so test-user cases can't spoil a held result", async () => {
    const seen: string[] = [];
    const cases = (rule: Rule): ProbeCase[] =>
      ["anon", "vr_a"].map((persona) => ({
        id: `route:${persona}`,
        rule: rule.id,
        persona,
        description: `${persona} calls GET /api/notes`,
      }));
    const result = await runProbes({
      contract: contractWith({ id: "notes-need-login", type: "route_auth", routes: ["GET /api/notes"] }),
      model: MODEL,
      context: fakeContext(),
      plugins: [
        plugin({
          handles: ["route_auth"],
          targets: ["app-http"],
          plan: cases,
          run: (planned) => {
            seen.push(planned.persona);
            return Promise.resolve(
              planned.persona === "anon"
                ? makeObservation({ probeCase: planned, operation: "GET", request: "GET /api/notes", status: 401 })
                : { ...makeObservation({ probeCase: planned, operation: "GET", request: "GET /api/notes", status: null }), error: "no such persona" },
            );
          },
          judge: () => ({ outcome: "not_reproduced" }),
        }),
      ],
      mode: "app-only",
    });
    expect(seen).toEqual(["anon"]);
    expect(result.results).toEqual([{ rule: "notes-need-login", outcome: "not_reproduced" }]);
    expect(result.cases_planned).toBe(1);
  });

  it("marks a route_auth rule not applicable when every route in it is listed as public", async () => {
    const empty = { id: "all-public", type: "route_auth", routes: [] } as unknown as Rule;
    const result = await runProbes({
      contract: contractWith(empty),
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["route_auth"] })],
      mode: "app-only",
    });
    expect(result.results).toEqual([
      {
        rule: "all-public",
        outcome: "not_applicable",
        reason: "Every route in this rule is listed as public in the routes: block.",
      },
    ]);
  });
});

describe("an app with one user", () => {
  it("makes rules about one user reaching another's data not applicable, and runs the rest", async () => {
    const check: Rule = {
      id: "app-check",
      type: "check",
      as: "anon",
      request: "GET /api/notes",
      fail_if: { status: "2xx" },
    };
    const route: Rule = { id: "route-iso", type: "route_isolation", table: "public.notes", routes: ["GET /api/notes/*"] };
    const result = await runProbes({
      contract: {
        version: "0.1",
        app: { name: "solo", users: "one" },
        rules: [ISOLATION, route, check],
      },
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["isolation", "route_isolation", "check"] })],
    });
    const byRule = Object.fromEntries(result.results.map((item) => [item.rule, item]));
    expect(byRule[ISOLATION.id]).toEqual({ rule: ISOLATION.id, outcome: "not_applicable", reason: ONE_USER_REASON });
    expect(byRule["route-iso"]?.outcome).toBe("not_applicable");
    expect(byRule["app-check"]?.outcome).not.toBe("not_applicable");
    expect(ONE_USER_REASON).toBe("This app has one user, so there is nobody else's data to reach.");
    expect(ruleIsAboutOtherUsers(check)).toBe(false);
  });

  it("changes nothing when the contract says many, or says nothing", async () => {
    for (const users of [undefined, "many" as const]) {
      const result = await runProbes({
        contract: { version: "0.1", app: { name: "x", ...(users === undefined ? {} : { users }) }, rules: [ISOLATION] },
        model: MODEL,
        context: fakeContext(),
        plugins: [plugin()],
      });
      expect(result.results[0]?.outcome).not.toBe("not_applicable");
    }
  });
});

describe("an ownership rule", () => {
  const ownership: Rule = {
    id: "notes-are-the-owners",
    type: "ownership",
    create: "POST /api/notes",
    body: { text: "{marker}" },
    read: "GET /api/notes/{id}",
  };
  const base = { version: "0.1" as const, app: { name: "notes" }, rules: [ownership] as [Rule] };
  const auth = { sign_in: "POST /login" };

  it("is not applicable on a Supabase app, which has its own rules for this", async () => {
    const result = await runProbes({
      contract: { ...base, auth },
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["ownership"] })],
    });
    expect(result.results[0]).toEqual({
      rule: ownership.id,
      outcome: "not_applicable",
      reason: OWNERSHIP_NEEDS_APP_SIGN_IN,
    });
  });

  it("is not tested without an auth: block, or when the test users couldn't sign in", async () => {
    const noAuth = await runProbes({
      contract: base,
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["ownership"] })],
      mode: "app-only",
    });
    expect(noAuth.results[0]?.outcome).toBe("not_tested");
    expect(noAuth.results[0]?.reason).toBe(OWNERSHIP_NEEDS_AUTH_BLOCK);

    const refused = await runProbes({
      contract: { ...base, auth },
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["ownership"] })],
      mode: "app-only",
      appUsersProblem: "POST /login answered HTTP 500, so the test user couldn't sign in.",
    });
    expect(refused.results[0]?.outcome).toBe("not_tested");
    expect(refused.results[0]?.reason).toContain("couldn't sign in");
  });

  it("goes to its plugin when the users are signed in, and is not applicable in an app with one user", async () => {
    const ran = await runProbes({
      contract: { ...base, auth },
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["ownership"] })],
      mode: "app-only",
    });
    expect(ran.results[0]?.outcome).not.toBe("not_applicable");
    expect(ran.results[0]?.reason).not.toBe(OWNERSHIP_NEEDS_AUTH_BLOCK);

    const solo = await runProbes({
      contract: { ...base, app: { name: "notes", users: "one" }, auth },
      model: MODEL,
      context: fakeContext(),
      plugins: [plugin({ handles: ["ownership"] })],
      mode: "app-only",
    });
    expect(solo.results[0]).toMatchObject({ outcome: "not_applicable", reason: ONE_USER_REASON });
  });
});
