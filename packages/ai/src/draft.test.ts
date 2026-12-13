import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AppModel, ColumnModel, RlsPolicy, TableModel } from "@validationroom/core";
import {
  debugRoutes,
  draftRulesFromSchema,
  ownerColumn,
  policyOwner,
  readScope,
  SCHEMA_DRAFT_NOTE,
  webhookRoutes,
} from "./draft.js";
import { runInit } from "./init.js";

function table(
  name: string,
  columns: ColumnModel[],
  policies: RlsPolicy[] = [],
  schema = "public",
): TableModel {
  return { schema, name, columns, rls_enabled: true, policies };
}

const uuid = (name: string, extra: Partial<ColumnModel> = {}): ColumnModel => ({
  name,
  data_type: "uuid",
  nullable: false,
  ...extra,
});
const toUser = { foreign_key: { table: "auth.users", column: "id" } };

// The shape of a typical Lovable app: profiles keyed by the user's id, a
// user_roles table, per-user orders, a public product list and private files.
const MODEL: AppModel = {
  tables: [
    table("profiles", [
      uuid("id", { is_primary_key: true, ...toUser }),
      { name: "display_name", data_type: "text", nullable: true },
      { name: "plan", data_type: "text", nullable: false },
      { name: "credits", data_type: "jsonb", nullable: true },
    ]),
    table("user_roles", [
      uuid("id", { is_primary_key: true }),
      uuid("user_id", toUser),
      { name: "role", data_type: "USER-DEFINED", nullable: false, enum_values: ["admin", "user"] },
    ]),
    table(
      "orders",
      [uuid("id", { is_primary_key: true }), uuid("customer_id", { foreign_key: { table: "public.profiles", column: "id" } }), uuid("user_id")],
      [{ name: "own", command: "SELECT", using: "(auth.uid() = user_id)" }],
    ),
    table(
      "products",
      [uuid("id", { is_primary_key: true }), { name: "price", data_type: "numeric", nullable: false }],
      [{ name: "anyone", command: "SELECT", roles: ["public"], using: "true" }],
    ),
    table(
      "reviews",
      [uuid("id", { is_primary_key: true }), uuid("user_id", toUser)],
      [{ name: "anyone", command: "SELECT", roles: ["public"], using: "true" }],
    ),
    table(
      "team_notes",
      [uuid("id", { is_primary_key: true }), uuid("author_id", toUser)],
      [{ name: "members", command: "SELECT", roles: ["authenticated"], using: "true" }],
    ),
    table("secrets", [uuid("user_id", toUser)], [], "private"),
  ],
  storage_buckets: [
    { id: "avatars", name: "avatars", public: true },
    { id: "invoices", name: "invoices", public: false },
  ],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

describe("drafting rules from the schema", () => {
  const rules = draftRulesFromSchema(MODEL);
  const byId = new Map(rules.map((rule) => [rule.id, rule]));

  it("treats a table keyed by the user's id, or with a column pointing at them, as per-user data", () => {
    expect(byId.get("profiles-owner-only")).toMatchObject({
      type: "isolation",
      table: "public.profiles",
      owner: "id",
      operations: ["delete", "select", "update"],
    });
    expect(byId.get("user_roles-owner-only")).toMatchObject({ owner: "user_id" });
    expect(byId.get("orders-owner-only")).toMatchObject({ owner: "user_id" });
  });

  it("only checks writes on a table whose policies let everyone read it, and leaves shared tables with no owner alone", () => {
    expect(byId.get("reviews-owner-only")).toMatchObject({ operations: ["delete", "update"] });
    expect(byId.has("reviews-not-public")).toBe(false);
    expect(rules.some((rule) => "table" in rule && rule.table === "public.products")).toBe(false);
  });

  it("keeps anonymous visitors out of a table shared only with signed-in users", () => {
    expect(byId.get("team_notes-owner-only")).toMatchObject({ operations: ["delete", "update"] });
    expect(byId.get("team_notes-not-public")).toMatchObject({ type: "private", tables: ["public.team_notes"] });
  });

  it("protects columns such as role and plan on a user's own rows", () => {
    expect(byId.get("profiles-protected-columns")).toMatchObject({
      type: "protected_columns",
      table: "public.profiles",
      owner: "id",
      columns: ["plan"],
    });
    expect(byId.get("user_roles-protected-columns")).toMatchObject({ columns: ["role"] });
  });

  it("makes private buckets private to the uploader and skips public ones", () => {
    expect(byId.get("invoices-bucket-private")).toMatchObject({
      type: "storage_private",
      bucket: "invoices",
      owner_path: "{uid}/*",
    });
    expect(byId.has("avatars-bucket-private")).toBe(false);
  });

  it("ignores tables outside the public schema", () => {
    expect(rules.some((rule) => "table" in rule && rule.table.startsWith("private."))).toBe(false);
  });

  it("writes every rule as a plain sentence with no claim about the app as a whole", () => {
    for (const rule of rules) {
      expect(rule.plain, rule.id).toMatch(/\.$/);
      expect(rule.plain, rule.id).not.toMatch(/\b(secure|safe|certified)\b/i);
    }
  });
});

describe("reading who a table's policies let read it", () => {
  it("recognises the usual ways of saying everyone, any signed-in user, or only the owner", () => {
    const withPolicy = (policy: RlsPolicy) => table("t", [], [policy]);
    expect(readScope(withPolicy({ name: "p", command: "SELECT", using: "true" }))).toBe("everyone");
    expect(
      readScope(withPolicy({ name: "p", command: "ALL", roles: ["authenticated"], using: "true" })),
    ).toBe("signed_in");
    expect(
      readScope(withPolicy({ name: "p", command: "SELECT", using: "(auth.uid() IS NOT NULL)" })),
    ).toBe("signed_in");
    expect(
      readScope(
        withPolicy({ name: "p", command: "SELECT", using: "(auth.role() = 'authenticated'::text)" }),
      ),
    ).toBe("signed_in");
    expect(readScope(withPolicy({ name: "p", command: "SELECT", using: "(auth.uid() = user_id)" }))).toBe(
      "owner",
    );
    expect(readScope(withPolicy({ name: "p", command: "INSERT", with_check: "true" }))).toBe("owner");
    expect(readScope(withPolicy({ name: "p", command: "SELECT", using: "(is_public = true)" }))).toBe(
      "everyone",
    );
    expect(
      readScope(
        withPolicy({ name: "p", command: "SELECT", roles: ["authenticated"], using: "(status = 'published'::text)" }),
      ),
    ).toBe("signed_in");
    expect(
      readScope(
        withPolicy({
          name: "p",
          command: "SELECT",
          using: "((auth.uid() = user_id) OR has_role(auth.uid(), 'admin'::app_role))",
        }),
      ),
    ).toBe("owner");
  });

  it("takes the owner from a policy that compares a column with the signed-in user", () => {
    const sessions = table(
      "sessions",
      [uuid("id", { is_primary_key: true }), uuid("coach_id"), uuid("gym_id")],
      [
        { name: "own", command: "SELECT", using: "(auth.uid() = coach_id)" },
        { name: "edit", command: "UPDATE", using: "(( SELECT auth.uid() AS uid) = coach_id)" },
        { name: "admin", command: "DELETE", using: "has_role(auth.uid(), 'admin'::app_role)" },
      ],
    );
    expect(policyOwner(sessions)).toBe("coach_id");
    expect(ownerColumn(sessions, new Set())).toBe("coach_id");
  });

  it("finds no owner on a table with no user column", () => {
    expect(ownerColumn(table("products", [uuid("id", { is_primary_key: true })]), new Set())).toBeUndefined();
  });
});

describe("init without an AI key", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function options(model: AppModel) {
    const cwd = mkdtempSync(join(tmpdir(), "vr-draft-"));
    dirs.push(cwd);
    return {
      appDir: cwd,
      supabaseUrl: "http://127.0.0.1:54321",
      anonKey: "anon",
      dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      cwd,
      appName: "shop",
      clients: [],
      ask: async () => "",
      discover: async () => model,
    };
  }

  it("writes the schema draft, asks nothing and says how the rules were made", async () => {
    const result = await runInit(options(MODEL));
    expect(result.questions).toEqual([]);
    // init adds the client_secrets rule to what was proposed.
    expect(result.proposed).toBe(result.contract.rules.length - 1);
    expect(result.contract.rules.map((rule) => rule.id)).toContain("orders-owner-only");
    expect(result.warnings).toContain(SCHEMA_DRAFT_NOTE);
  });

  it("says what to do when the schema points to no rule", async () => {
    const empty: AppModel = { ...MODEL, tables: [], storage_buckets: [] };
    const result = await runInit(options(empty));
    expect(result.contract.rules.map((rule) => rule.type)).toEqual(["client_secrets"]);
    expect(result.warnings.join(" ")).toMatch(/add an AI key/);
  });
  it("falls back to the schema draft when every AI vendor fails, and says which key to replace", async () => {
    const refused = {
      spec: { vendor: "anthropic" as const, model: "anthropic-cheap" },
      generate: async () => {
        throw new Error("invalid x-api-key");
      },
    };
    const result = await runInit({ ...options(MODEL), clients: [refused] });
    expect(result.contract.rules.map((rule) => rule.id)).toContain("orders-owner-only");
    expect(result.warnings.join(" ")).toMatch(/invalid x-api-key/);
    expect(result.warnings.join(" ")).toMatch(/\/connect/);
    expect(result.warnings).toContain(SCHEMA_DRAFT_NOTE);
  });
});

describe("routes every app should check", () => {
  const routes = (list: [string, string[]][]): AppModel =>
    ({
      tables: [],
      storage_buckets: [],
      auth: {},
      api_routes: list.map(([path, methods]) => ({ path, methods })),
    }) as unknown as AppModel;

  it("finds webhook routes that take POST", () => {
    const model = routes([
      ["/api/webhooks/stripe", ["POST"]],
      ["/api/stripe-webhook", []],
      ["/api/hooks/resend", ["POST", "GET"]],
      ["/api/webhooks/status", ["GET"]],
      ["/api/notes", ["POST"]],
    ]);
    expect(webhookRoutes(model)).toEqual([
      "POST /api/hooks/resend",
      "POST /api/stripe-webhook",
      "POST /api/webhooks/stripe",
    ]);
  });

  it("finds debug, test and seed routes, but not webhooks or ordinary names", () => {
    const model = routes([
      ["/api/debug", ["GET"]],
      ["/api/admin/seed", ["POST"]],
      ["/api/test", []],
      ["/api/testimonials", ["GET"]],
      ["/api/webhooks/test", ["POST"]],
      ["/api/latest", ["GET"]],
    ]);
    expect(debugRoutes(model)).toEqual(["GET /api/debug", "GET /api/test", "POST /api/admin/seed"]);
  });
});
