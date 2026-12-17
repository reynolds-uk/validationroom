import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AppModel, Contract } from "@validationroom/core";
import {
  CLIENT_SECRETS_RULE,
  NOTHING_FROM_SCHEMA,
  runInit,
  standardRules,
  viewsRule,
  type DiscoverFunction,
} from "./init.js";
import type { ModelClient, Vendor } from "./model.js";
import type { RuleQuestion } from "./rules.js";
import { rulesPrompt } from "./rules.js";
import { describeApp } from "./sign-in.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-init-"));
  dirs.push(dir);
  return dir;
}

const MODEL: AppModel = {
  tables: [
    {
      schema: "public",
      name: "expenses",
      columns: [{ name: "user_id", data_type: "uuid", nullable: false }],
      rls_enabled: true,
      policies: [],
    },
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const discover: DiscoverFunction = async () => MODEL;

const RULE = {
  id: "expenses-owner-only",
  type: "isolation",
  table: "public.expenses",
  owner: "user_id",
  operations: ["select"],
  plain: "Staff can only see their own expenses.",
};

function client(vendor: Vendor, rules: unknown[], calls: { count: number }): ModelClient {
  return {
    spec: { vendor, model: `${vendor}-cheap` },
    generate: async () => {
      calls.count += 1;
      return { text: JSON.stringify({ rules }), usage: { inputTokens: 1, outputTokens: 1 } };
    },
  };
}

function baseOptions(
  cwd: string,
  clients: ModelClient[],
  ask: (q: RuleQuestion) => Promise<string>,
) {
  return {
    appDir: cwd,
    supabaseUrl: "http://127.0.0.1:54321",
    anonKey: "anon",
    dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    cwd,
    clients,
    ask,
    discover,
  };
}

describe("runInit", () => {
  it("proposes agreed rules and caches them by app-model hash", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const clients = [client("anthropic", [RULE], calls), client("openai", [RULE], calls)];
    const asked: RuleQuestion[] = [];

    const first = await runInit(
      baseOptions(cwd, clients, async (question) => {
        asked.push(question);
        return "";
      }),
    );

    expect(first.contract.rules).toHaveLength(2);
    expect(first.contract.rules[1]).toEqual(CLIENT_SECRETS_RULE);
    expect(first.cached).toBe(false);
    expect(asked).toEqual([]);
    expect(calls.count).toBe(2);

    const second = await runInit(
      baseOptions(cwd, clients, async () => {
        throw new Error("should not ask again");
      }),
    );

    expect(second.cached).toBe(true);
    expect(second.contract.rules).toHaveLength(2);
    expect(calls.count).toBe(2);
  });

  it("asks about a single-vendor rule and honours the answer", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const clients = [client("anthropic", [RULE], calls), client("openai", [], calls)];
    let question: RuleQuestion | undefined;

    const result = await runInit(
      baseOptions(cwd, clients, async (q) => {
        question = q;
        return "yes";
      }),
    );

    expect(question?.kind).toBe("keep");
    expect(result.contract.rules).toHaveLength(2);
    expect(result.answers[question?.id ?? ""]).toBe("yes");
  });

  it("uses the default answer for a field conflict", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const other = {
      id: "expenses-owner-only",
      type: "isolation",
      table: "public.expenses",
      owner: "id",
      operations: ["select"],
    };

    const result = await runInit(
      baseOptions(
        cwd,
        [client("anthropic", [RULE], calls), client("openai", [other], calls)],
        async () => "",
      ),
    );

    // The two vendors disagree on the owner, so the default (the first
    // vendor's value) keeps the rule.
    expect(result.contract.rules).toHaveLength(2);
    expect(result.contract.rules[0]).toMatchObject({ owner: "user_id" });
  });

  it("keeps the rules in an existing contract and only asks about new targets", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const existing: Contract = {
      version: "0.1",
      app: { name: "expenses" },
      rules: [
        {
          id: "old-rule",
          type: "isolation",
          table: "public.expenses",
          owner: "user_id",
          operations: ["select"],
        },
      ],
    };
    const asked: RuleQuestion[] = [];

    const result = await runInit({
      ...baseOptions(
        cwd,
        [client("anthropic", [RULE], calls), client("openai", [RULE], calls)],
        async (question) => {
          asked.push(question);
          return "";
        },
      ),
      existingContract: existing,
    });

    expect(asked).toEqual([]);
    expect(result.contract.rules.map((rule) => rule.id)).toEqual(["old-rule", "no-secret-keys-in-browser"]);
  });

  it("keeps the app's details and policy from an existing contract", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const existing: Contract = {
      version: "0.1",
      app: {
        name: "expenses",
        url: "https://expenses.example.com",
        owner: "Example Ltd",
        data: "personal",
      },
      rules: [
        {
          id: "old-rule",
          type: "isolation",
          table: "public.expenses",
          owner: "user_id",
          operations: ["select"],
        },
      ],
      policy: { fail_on_not_tested: true },
    };

    const result = await runInit({
      ...baseOptions(
        cwd,
        [client("anthropic", [RULE], calls), client("openai", [RULE], calls)],
        async () => "",
      ),
      existingContract: existing,
    });

    expect(result.contract.app).toMatchObject({
      name: "expenses",
      url: "https://expenses.example.com",
      owner: "Example Ltd",
      data: "personal",
    });
    expect(result.contract.policy).toEqual({ fail_on_not_tested: true });
  });

  it("gives the owner's words to the models, keeps them in the contract and caches by them", async () => {
    const cwd = tempDir();
    const prompts: string[] = [];
    const recording = (vendor: Vendor): ModelClient => ({
      spec: { vendor, model: `${vendor}-cheap` },
      generate: async (request) => {
        prompts.push(request.prompt);
        return { text: JSON.stringify({ rules: [RULE] }), usage: { inputTokens: 1, outputTokens: 1 } };
      },
    });
    const clients = [recording("anthropic"), recording("openai")];
    const intent = { purpose: "Expense claims", never: ["staff see each other's claims"] };

    const first = await runInit({ ...baseOptions(cwd, clients, async () => ""), intent });
    expect(first.contract.app.intent).toEqual(intent);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain("staff see each other's claims");

    // Different words, different proposals: the cache doesn't answer for them.
    await runInit({ ...baseOptions(cwd, clients, async () => ""), intent: { purpose: "Payroll" } });
    expect(prompts).toHaveLength(4);
  });

  it("keeps the existing contract's app fields, policy and intent on a re-run", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const existing: Contract = {
      version: "0.1",
      app: {
        name: "expenses",
        url: "https://expenses.example",
        data: "personal",
        intent: { purpose: "Expense claims" },
      },
      policy: { fail_on_not_tested: true },
      rules: [
        {
          id: "old-rule",
          type: "isolation",
          table: "public.expenses",
          owner: "user_id",
          operations: ["select"],
        },
      ],
    };
    const result = await runInit({
      ...baseOptions(
        cwd,
        [client("anthropic", [RULE], calls), client("openai", [RULE], calls)],
        async () => "",
      ),
      existingContract: existing,
    });
    expect(result.contract.app).toEqual(existing.app);
    expect(result.contract.policy).toEqual(existing.policy);
  });

  it("says when what must never happen can't be drafted without a model", async () => {
    const cwd = tempDir();
    const result = await runInit({
      ...baseOptions(cwd, [], async () => ""),
      intent: { never: ["a slot is booked twice"] },
    });
    expect(result.contract.app.intent?.never).toEqual(["a slot is booked twice"]);
    expect(result.warnings.join("\n")).toContain("needs an AI model");
  });

  it("writes a contract with the secret-keys check when nothing else can be drafted", async () => {
    const cwd = tempDir();
    const noUserTables: AppModel = {
      tables: [
        {
          schema: "public",
          name: "settings",
          columns: [{ name: "key", data_type: "text", nullable: false }],
          rls_enabled: true,
          policies: [],
        },
      ],
      storage_buckets: [],
      auth: { anon_key_enabled: true },
      api_routes: [],
    };
    const result = await runInit({
      ...baseOptions(cwd, [], async () => ""),
      discover: async () => noUserTables,
    });
    expect(result.contract.rules).toEqual([CLIENT_SECRETS_RULE]);
    expect(result.proposed).toBe(0);
    expect(result.warnings).toContain(NOTHING_FROM_SCHEMA);
  });

  it("adds webhook and debug route rules when the app has those routes", () => {
    const rules = standardRules({
      ...MODEL,
      api_routes: [
        { path: "/api/webhooks/stripe", methods: ["POST"] },
        { path: "/api/debug", methods: ["GET"] },
      ],
    });
    expect(rules.map((rule) => [rule.id, rule.type])).toEqual([
      ["no-secret-keys-in-browser", "client_secrets"],
      ["webhooks-check-signatures", "webhook_signature"],
      ["debug-routes-need-sign-in", "route_auth"],
    ]);
    expect(standardRules(MODEL)).toEqual([CLIENT_SECRETS_RULE]);
  });
});

describe("an app that signs nobody in", () => {
  const NO_USERS: AppModel = {
    ...MODEL,
    tables: [
      {
        schema: "public",
        name: "follows",
        columns: [{ name: "email", data_type: "text", nullable: false }],
        rls_enabled: true,
        policies: [],
      },
    ],
  };
  const ROUTE_RULE = {
    id: "follow-needs-session",
    type: "route_auth",
    routes: ["POST /api/follow"],
    plain: "Following requires a signed-in session.",
  };
  const PRIVATE_RULE = {
    id: "follows-private",
    type: "private",
    tables: ["public.follows"],
    signed_in: true,
    plain: "Only the server can read follows.",
  };

  it("leaves out drafted rules about signed-in users, and says so", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const clients = [
      client("anthropic", [ROUTE_RULE, PRIVATE_RULE], calls),
      client("openai", [ROUTE_RULE, PRIVATE_RULE], calls),
    ];
    const result = await runInit({
      ...baseOptions(cwd, clients, async () => ""),
      discover: async () => ({ ...NO_USERS, api_routes: [{ path: "/api/follow", methods: ["POST"] }] }),
    });
    expect(result.contract.rules.map((rule) => rule.type).sort()).toEqual(["client_secrets", "private"]);
    expect(result.warnings.join("\n")).toContain("Nothing in this app signs people in with Supabase");
    expect(result.warnings.join("\n")).toContain("Following requires a signed-in session.");
  });

  it("keeps them when the code calls Supabase sign-in", async () => {
    const cwd = tempDir();
    mkdirSync(join(cwd, "app"), { recursive: true });
    writeFileSync(join(cwd, "app", "page.tsx"), "const { data } = await supabase.auth.getUser();\n");
    const calls = { count: 0 };
    const clients = [client("anthropic", [ROUTE_RULE], calls), client("openai", [ROUTE_RULE], calls)];
    const result = await runInit({
      ...baseOptions(cwd, clients, async () => ""),
      discover: async () => ({ ...NO_USERS, api_routes: [{ path: "/api/follow", methods: ["POST"] }] }),
    });
    expect(result.contract.rules.some((rule) => rule.type === "route_auth")).toBe(true);
  });
});

describe("viewsRule", () => {
  const view = {
    schema: "public",
    name: "expense_totals",
    security_invoker: false,
    anon_can_select: true,
    authenticated_can_select: true,
    base_tables: ["public.expenses"],
  };

  it("names views that run as their owner over tables with row level security", () => {
    const rule = viewsRule({ ...MODEL, views: [view] }, []);
    expect(rule).toMatchObject({ type: "private", signed_in: true, tables: ["public.expense_totals"] });
  });

  it("leaves out views that are covered, run as the caller, aren't served or read open tables", () => {
    const covered = [{ id: "x", type: "private" as const, tables: ["public.expense_totals"] as [string] }];
    expect(viewsRule({ ...MODEL, views: [view] }, covered)).toBeUndefined();
    expect(viewsRule({ ...MODEL, views: [{ ...view, security_invoker: true }] }, [])).toBeUndefined();
    expect(
      viewsRule({ ...MODEL, views: [{ ...view, anon_can_select: false, authenticated_can_select: false }] }, []),
    ).toBeUndefined();
    expect(viewsRule({ ...MODEL, views: [{ ...view, base_tables: ["public.other"] }] }, [])).toBeUndefined();
    expect(viewsRule(MODEL, [])).toBeUndefined();
  });
});

describe("what the scan found", () => {
  const SCANNED: AppModel = {
    tables: [
      { schema: "public", name: "follows", columns: [], rls_enabled: true, policies: [] },
      { schema: "public", name: "posts", columns: [], rls_enabled: false, policies: [] },
    ],
    views: [
      {
        schema: "public",
        name: "counts",
        security_invoker: false,
        anon_can_select: true,
        authenticated_can_select: true,
        base_tables: ["public.follows"],
      },
    ],
    functions: [
      { schema: "public", name: "top_up", security_definer: true, anon_can_execute: true, authenticated_can_execute: true },
    ],
    storage_buckets: [{ id: "receipts", name: "receipts", public: false }],
    auth: { anon_key_enabled: true },
    api_routes: [{ path: "/api/follow", methods: ["POST"] }],
  };

  it("is said in plain sentences", () => {
    const text = describeApp(SCANNED, tempDir()).join("\n");
    expect(text).toContain("2 tables: 1 has row level security on and no policy, so only the server can read or write it (public.follows)");
    expect(text).toContain("1 has row level security off, so anyone can read it (public.posts)");
    expect(text).toContain("1 view is served by Supabase's API (public.counts); 1 of them runs with the owner's rights");
    expect(text).toContain("1 database function can be called through the API (top_up).");
    expect(text).toContain("1 storage bucket: receipts (private).");
    expect(text).toContain("1 API route: POST /api/follow.");
    expect(text).toContain("Nothing signs people in with Supabase");
    expect(describeApp(MODEL, tempDir()).join("\n")).toContain("People sign in with Supabase");
  });

  it("goes to the models with the app model", () => {
    expect(rulesPrompt(MODEL)).toBe(JSON.stringify(MODEL, null, 2));
    expect(rulesPrompt(MODEL, undefined, ["One table."])).toContain("What a scan of the app found");
  });

  it("is shown before drafting, and the owner's correction and answers are kept", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    let shown: string[] = [];
    const result = await runInit({
      ...baseOptions(cwd, [client("anthropic", [RULE], calls), client("openai", [RULE], calls)], async () => ""),
      onFacts: async (facts) => {
        shown = facts;
        return { correction: "editors sign in with a password", intent: { purpose: "Expenses for staff" } };
      },
    });
    expect(shown.length).toBeGreaterThan(0);
    expect(result.contract.app.intent?.purpose).toBe("Expenses for staff");
    expect(result.contract.app.intent?.users).toBe(
      "The owner says the scan got this wrong: editors sign in with a password",
    );
  });
});

describe("runInit on an app with no Supabase project", () => {
  function nodeApp(): string {
    const dir = tempDir();
    writeFileSync(
      join(dir, "server.js"),
      [
        'app.get("/", home);',
        'app.get("/login", page);',
        'app.get("/api/notes", list);',
        'app.post("/api/notes", add);',
      ].join("\n"),
    );
    return dir;
  }
  const options = (cwd: string) => ({
    appDir: cwd,
    cwd,
    clients: [] as ModelClient[],
    ask: async () => "",
  });

  it("guesses the routes block, writes a rule for the private routes, and says it is a guess", async () => {
    const result = await runInit(options(nodeApp()));
    expect(result.contract.routes).toEqual({
      public: ["GET /", "GET /login"],
      private: ["GET /api/notes", "POST /api/notes"],
    });
    expect(result.contract.rules.find((rule) => rule.id === "routes-need-sign-in")).toMatchObject({
      type: "route_auth",
      routes: ["GET /api/notes", "POST /api/notes"],
    });
    expect(result.warnings.join("\n")).toContain("by reading the code. There may be more.");
    expect(result.warnings.join("\n")).toContain("routes: block in the contract is a guess");
  });

  it("uses the owner's answer, and does not call it a guess", async () => {
    const result = await runInit({
      ...options(nodeApp()),
      askPublicRoutes: async (found) => found.filter((route) => route === "GET /api/notes"),
    });
    expect(result.contract.routes?.public).toEqual(["GET /api/notes"]);
    expect(result.contract.routes?.private).toEqual(["GET /", "GET /login", "POST /api/notes"]);
    expect(result.warnings.join("\n")).not.toContain("is a guess");
  });

  it("drops a drafted rule for routes the block already covers, so no route is tested twice", async () => {
    const calls = { count: 0 };
    const drafted = [
      { id: "notes-get", type: "route_auth", routes: ["GET /api/notes"], plain: "Notes need a sign-in." },
      { id: "notes-post", type: "route_auth", routes: ["POST /api/notes"], plain: "Notes need a sign-in." },
    ];
    const result = await runInit({
      ...options(nodeApp()),
      clients: [client("anthropic", drafted, calls)],
    });
    const ids = result.contract.rules.map((rule) => rule.id);
    expect(ids).toContain("routes-need-sign-in");
    expect(ids).not.toContain("notes-get");
    expect(ids).not.toContain("notes-post");
    // No Supabase, so the key rule doesn't name a Supabase key.
    expect(result.contract.rules.find((rule) => rule.type === "client_secrets")?.plain).toBe(
      "No secret key is written into the code or reaches the browser.",
    );
  });

  it("keeps a routes block the contract already has, and asks nothing", async () => {
    const existing = {
      version: "0.1",
      app: { name: "x" },
      routes: { public: ["GET /"] },
      rules: [CLIENT_SECRETS_RULE],
    } as Contract;
    let asked = false;
    const result = await runInit({
      ...options(nodeApp()),
      existingContract: existing,
      askPublicRoutes: async () => {
        asked = true;
        return [];
      },
    });
    expect(asked).toBe(false);
    expect(result.contract.routes).toEqual({ public: ["GET /"] });
  });

  it("with one user, keeps rules about one user reaching another's data out and writes app.users", async () => {
    const cwd = tempDir();
    const calls = { count: 0 };
    const result = await runInit({
      ...baseOptions(cwd, [client("anthropic", [RULE], calls), client("openai", [RULE], calls)], async () => ""),
      askUsers: async () => "one",
    });
    expect(result.contract.app.users).toBe("one");
    expect(result.contract.rules.some((rule) => rule.type === "isolation")).toBe(false);
    expect(result.contract.rules[0]?.type).toBe("client_secrets");
  });

  it("with many users, or no answer, keeps the rules as they are", async () => {
    for (const answer of ["many" as const, undefined]) {
      const cwd = tempDir();
      const calls = { count: 0 };
      const result = await runInit({
        ...baseOptions(cwd, [client("anthropic", [RULE], calls), client("openai", [RULE], calls)], async () => ""),
        askUsers: async () => answer,
      });
      expect(result.contract.rules.some((rule) => rule.type === "isolation")).toBe(true);
      expect(result.contract.app.users).toBe(answer);
    }
  });
});
