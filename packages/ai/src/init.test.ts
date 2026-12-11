import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AppModel, Contract } from "@validationroom/core";
import { runInit, type DiscoverFunction } from "./init.js";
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

    expect(first.contract.rules).toHaveLength(1);
    expect(first.cached).toBe(false);
    expect(asked).toEqual([]);
    expect(calls.count).toBe(2);

    const second = await runInit(
      baseOptions(cwd, clients, async () => {
        throw new Error("should not ask again");
      }),
    );

    expect(second.cached).toBe(true);
    expect(second.contract.rules).toHaveLength(1);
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
    expect(result.contract.rules).toHaveLength(1);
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
    expect(result.contract.rules).toHaveLength(1);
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
    expect(result.contract.rules.map((rule) => rule.id)).toEqual(["old-rule"]);
  });
});
