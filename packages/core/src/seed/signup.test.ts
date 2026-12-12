import { describe, expect, it } from "vitest";
import type { AppModel, Contract } from "../types/index.js";
import { seedApp } from "./index.js";
import { diagnoseSignUp, explainSignUpFailure, type SignUpDb } from "./signup.js";

const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

function fakeDb(fail: { insert?: unknown; triggers?: unknown; role?: unknown } = {}): {
  db: SignUpDb;
  sql: string[];
  ended: () => boolean;
} {
  const sql: string[] = [];
  let ended = false;
  const db: SignUpDb = {
    async query(text: string) {
      const trimmed = text.trim();
      sql.push(trimmed.split(/\s+/).slice(0, 4).join(" "));
      if (trimmed.startsWith("select t.tgname")) {
        if (fail.triggers !== undefined) throw fail.triggers;
        return {
          rows: [
            { name: "on_auth_user_created", function: "handle_new_user()" },
            { name: "on_signup_profile", function: "public.make_profile()" },
          ],
        };
      }
      if (trimmed.startsWith("set local role") && fail.role !== undefined) throw fail.role;
      if (trimmed.startsWith("insert into auth.users") && fail.insert !== undefined) {
        throw fail.insert;
      }
      return { rows: [] };
    },
    async end() {
      ended = true;
    },
  };
  return { db, sql, ended: () => ended };
}

describe("diagnoseSignUp", () => {
  it("returns Postgres's reason and the triggers, and always rolls back", async () => {
    const error = Object.assign(new Error('relation "public.categories" does not exist'), {
      code: "42P01",
      where: "PL/pgSQL function public.handle_new_user() line 5 at SQL statement",
    });
    const fake = fakeDb({ insert: error });
    const failure = await diagnoseSignUp(DB, async () => fake.db);

    expect(failure).toEqual({
      message: 'relation "public.categories" does not exist',
      code: "42P01",
      where: "PL/pgSQL function public.handle_new_user() line 5 at SQL statement",
      triggers: [
        { name: "on_auth_user_created", function: "handle_new_user()" },
        { name: "on_signup_profile", function: "public.make_profile()" },
      ],
    });
    expect(fake.sql).toContain("begin");
    expect(fake.sql).toContain("set local role supabase_auth_admin");
    expect(fake.sql.at(-1)).toBe("rollback");
    expect(fake.ended()).toBe(true);
  });

  it("returns nothing when the sign-up works, and still rolls back", async () => {
    const fake = fakeDb({ role: new Error("role does not exist") });
    expect(await diagnoseSignUp(DB, async () => fake.db)).toBeUndefined();
    expect(fake.sql).toContain("rollback to savepoint as_auth");
    expect(fake.sql.at(-1)).toBe("rollback");
  });

  it("returns nothing when it can't connect or there is no auth schema", async () => {
    expect(
      await diagnoseSignUp(DB, async () => {
        throw new Error("connection refused");
      }),
    ).toBeUndefined();
    const fake = fakeDb({ triggers: new Error('schema "auth" does not exist') });
    expect(await diagnoseSignUp(DB, async () => fake.db)).toBeUndefined();
    expect(fake.ended()).toBe(true);
  });

  it("refuses a database that isn't on this machine", async () => {
    await expect(
      diagnoseSignUp("postgresql://postgres:x@db.example.com:5432/postgres", async () => fakeDb().db),
    ).rejects.toThrow();
  });

  it("copes with an error that isn't an Error", async () => {
    const fake = fakeDb({ insert: "plain text" });
    expect(await diagnoseSignUp(DB, async () => fake.db)).toMatchObject({ message: "plain text" });
  });
});

describe("explainSignUpFailure", () => {
  const where = "PL/pgSQL function public.handle_new_user() line 5 at SQL statement";

  it("points a missing table at the dashboard and supabase db pull", () => {
    const text = explainSignUpFailure({
      message: 'relation "profiles" does not exist',
      code: "42P01",
      where,
      triggers: [],
    });
    expect(text).toContain(
      'Creating a user fails on the local copy: relation "profiles" does not exist in public.handle_new_user.',
    );
    expect(text).toContain("profiles isn't created by any of the app's migrations");
    expect(text).toContain("supabase db pull");
    expect(text).toContain("npx validationroom start");
  });

  it("says the same for a missing column or function", () => {
    expect(
      explainSignUpFailure({ message: 'column "plan" does not exist', code: "42703", triggers: [] }),
    ).toContain("That column isn't created");
    expect(
      explainSignUpFailure({ message: "function x() does not exist", code: "42883", triggers: [] }),
    ).toContain("That function isn't created");
  });

  it("names the triggers when a row is made twice", () => {
    const twice = {
      message: 'duplicate key value violates unique constraint "profiles_user_id_key"',
      code: "23505",
      where,
    };
    expect(
      explainSignUpFailure({
        ...twice,
        triggers: [
          { name: "a", function: "public.one()" },
          { name: "b", function: "public.two()" },
        ],
      }),
    ).toContain("auth.users has 2 triggers, a (public.one()), b (public.two()), and more than one");
    expect(
      explainSignUpFailure({ ...twice, triggers: [{ name: "a", function: "public.one()" }] }),
    ).toContain("The new user's row is made twice");
  });

  it("explains a permission error and leaves other errors as Postgres gave them", () => {
    expect(
      explainSignUpFailure({ message: "permission denied for table profiles", code: "42501", triggers: [] }),
    ).toContain("security definer");
    expect(explainSignUpFailure({ message: "something else", triggers: [] })).toBe(
      "Creating a user fails on the local copy: something else.",
    );
  });
});

describe("seedApp when a test user can't be created", () => {
  const contract: Contract = {
    version: "0.1",
    app: { name: "t" },
    rules: [{ id: "api-login", type: "route_auth", routes: ["GET /api/x"] }],
  };
  const model = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;
  const refuses = (async () =>
    Response.json(
      { msg: "Database error creating new user" },
      { status: 500 },
    )) as unknown as typeof fetch;
  const base = {
    runId: "run1",
    supabaseUrl: "http://127.0.0.1:54321",
    anonKey: "anon",
    serviceKey: "service",
    contract,
    model,
    fetchImpl: refuses,
  };

  it("gives the reason the local database found", async () => {
    await expect(
      seedApp({ ...base, diagnoseSignUp: async () => "Creating a user fails: it's the trigger." }),
    ).rejects.toThrow(
      /\(HTTP 500: Database error creating new user\)\. Creating a user fails: it's the trigger\./,
    );
  });

  it("falls back to the general explanation when the check finds nothing or fails", async () => {
    await expect(seedApp({ ...base, diagnoseSignUp: async () => undefined })).rejects.toThrow(
      /usually because a trigger on auth.users/,
    );
    await expect(
      seedApp({
        ...base,
        diagnoseSignUp: async () => {
          throw new Error("no");
        },
      }),
    ).rejects.toThrow(/usually because a trigger on auth.users/);
  });
});
