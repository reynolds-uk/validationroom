import { describe, expect, it, vi } from "vitest";
import type { AppModel, AdvisoryContext } from "@validationroom/core";
import { advisoriesFromLints, SPLINTER_SQL, splinterPlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

function context(rows: Record<string, unknown>[]): {
  context: AdvisoryContext;
  query: ReturnType<typeof vi.fn>;
} {
  const query = vi.fn(async () => rows);
  return { context: { query }, query };
}

describe("advisoriesFromLints", () => {
  it("maps a lint row to a stable advisory id and a readable detail", () => {
    const [advisory] = advisoriesFromLints([
      {
        name: "rls_disabled_in_public",
        title: "RLS Disabled in Public",
        level: "ERROR",
        detail: "Table public.expenses is public",
        remediation: "https://supabase.com/docs/guides/database/postgres/row-level-security",
        cache_key: "rls_disabled_in_public_public_expenses",
      },
    ]);

    expect(advisory?.id).toBe("splinter:rls_disabled_in_public_public_expenses");
    expect(advisory?.detail).toContain("RLS Disabled in Public (ERROR).");
    expect(advisory?.detail).toContain("Table public.expenses is public.");
    expect(advisory?.detail).toContain("Remediation: https://supabase.com/docs");
  });

  it("keeps one item per cache key and falls back when fields are missing", () => {
    const advisories = advisoriesFromLints([
      { name: "auth_users_exposed", cache_key: "auth_users_exposed" },
      { name: "auth_users_exposed", cache_key: "auth_users_exposed" },
      {},
    ]);

    expect(advisories).toHaveLength(2);
    expect(advisories[0]?.id).toBe("splinter:auth_users_exposed");
    expect(advisories[0]?.detail).toBe("auth_users_exposed.");
    expect(advisories[1]?.id).toBe("splinter:lint");
  });
});

describe("splinterPlugin", () => {
  it("has a namespace id and runs the vendored SQL once", async () => {
    const { context: ctx, query } = context([
      {
        name: "public_bucket_allows_listing",
        title: "Public Bucket Allows Listing",
        level: "WARN",
        detail: "Bucket receipts is public",
        cache_key: "public_bucket_allows_listing_receipts",
      },
    ]);

    expect(splinterPlugin.id).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
    const advisories = await splinterPlugin.analyse(MODEL, ctx);

    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(SPLINTER_SQL);
    expect(advisories).toEqual([
      {
        id: "splinter:public_bucket_allows_listing_receipts",
        detail: "Public Bucket Allows Listing (WARN). Bucket receipts is public.",
      },
    ]);
  });

  it("passes a query failure up to the runner", async () => {
    const ctx: AdvisoryContext = {
      query: async () => {
        throw new Error("permission denied for schema auth");
      },
    };

    await expect(splinterPlugin.analyse(MODEL, ctx)).rejects.toThrow(
      "permission denied for schema auth",
    );
  });
});
