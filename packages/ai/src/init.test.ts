import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AppModel, Contract } from "@validationroom/core";
import {
  CLIENT_SECRETS_RULE,
  NOTHING_FROM_SCHEMA,
  runInit,
  standardRules,
  type DiscoverFunction,
} from "./init.js";
import type { ModelClient, Vendor } from "./model.js";
import type { RuleQuestion } from "./rules.js";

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
