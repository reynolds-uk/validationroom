import { Client } from "pg";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rebuildDatabase, tablesThatMayDiffer } from "../packages/core/src/rebuild/index.js";
import { readLocalSupabase, repoRoot } from "./harness.js";

// The rebuild against real Postgres: the local Supabase's server, in a
// database of its own that this test creates and drops. Runs with
// VR_FIXTURES=1 (`pnpm fixtures`), after `supabase start`.

const enabled = process.env["VR_FIXTURES"] === "1";
const migrationsDir = join(repoRoot, "fixtures", "rebuild", "supabase", "migrations");

async function withClient<T>(url: string, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

describe.skipIf(!enabled)("rebuild on real Postgres", () => {
  it("applies what it can, keeps the earlier version of duplicates and records the rest", async () => {
    const { dbUrl } = readLocalSupabase();
    const url = new URL(dbUrl);
    url.pathname = "/vr_rebuild_test";
    const testUrl = url.toString();

    await withClient(dbUrl, async (client) => {
      await client.query("drop database if exists vr_rebuild_test with (force)");
      await client.query("create database vr_rebuild_test");
    });

    try {
      const result = await rebuildDatabase({ dbUrl: testUrl, migrationsDir });

      expect(result.files).toHaveLength(8);
      expect(result.clean).toBe(4);
      expect(result.steps).toEqual([
        expect.objectContaining({
          file: "20250101000002_seed_user.sql",
          statement: 1,
          kind: "INSERT",
          table: "public.notes",
          outcome: "skipped_data",
          code: "23503",
        }),
        expect.objectContaining({
          file: "20250101000003_duplicate_policy.sql",
          statement: 1,
          kind: "CREATE POLICY",
          table: "public.notes",
          outcome: "skipped_exists",
          code: "42710",
        }),
        expect.objectContaining({
          file: "20250101000004_early_policy.sql",
          statement: 1,
          kind: "CREATE POLICY",
          table: "public.tags",
          outcome: "applied_late",
        }),
        expect.objectContaining({
          file: "20250101000006_dashboard.sql",
          statement: 1,
          kind: "ALTER TABLE",
          table: "public.dashboard_only",
          outcome: "not_applied",
          code: "42P01",
        }),
      ]);
      expect(JSON.stringify(result)).not.toContain("hello; world");
      expect(tablesThatMayDiffer(result)).toEqual(["public.dashboard_only", "public.notes", "public.tags"]);

      await withClient(testUrl, async (client) => {
        const policies = await client.query<{ policyname: string; tablename: string; qual: string | null }>(
          "select policyname, tablename, qual from pg_policies where schemaname = 'public' order by policyname",
        );
        expect(policies.rows.map((row) => `${row.tablename}: ${row.policyname}`)).toEqual([
          "notes: Owners insert notes",
          "notes: Owners read notes",
          "tags: Read tags",
        ]);
        // The first migration's policy is the one kept.
        const read = policies.rows.find((row) => row.policyname === "Owners read notes");
        expect(read?.qual).toContain("00000000-0000-0000-0000-000000000000");

        const tables = await client.query<{ tablename: string }>(
          "select tablename from pg_tables where schemaname = 'public' order by tablename",
        );
        expect(tables.rows.map((row) => row.tablename)).toEqual([
          "after_reset",
          "notes",
          "plain_name",
          "profiles",
          "tags",
        ]);
        const index = await client.query("select 1 from pg_indexes where indexname = 'notes_owner_idx'");
        expect(index.rowCount).toBe(1);
        const rows = await client.query("select count(*)::int as n from public.notes");
        expect(rows.rows[0]).toEqual({ n: 0 });
      });

      // A second run finds the app's tables and leaves the database alone.
      const again = await rebuildDatabase({ dbUrl: testUrl, migrationsDir });
      expect(again).toMatchObject({ reused: true, steps: [] });
    } finally {
      await withClient(dbUrl, async (client) => {
        await client.query("drop database if exists vr_rebuild_test with (force)");
      });
    }
  });
});
