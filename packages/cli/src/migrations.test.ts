import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { explainStartError, migrationProblems } from "./migrations.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-migrations-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

// Each case is one we met on real Lovable apps.
describe("migration problems found before supabase start", () => {
  it("finds two migrations with the same version", () => {
    const dir = repo({
      "supabase/migrations/20260512_allow_reads.sql": "select 1;",
      "supabase/migrations/20260512_prevent_loans.sql": "select 1;",
    });
    expect(migrationProblems(dir)[0]?.problem).toContain("share the version 20260512");
  });

  it("finds a change to storage.objects and an insert of a fixed user id", () => {
    const dir = repo({
      "supabase/migrations/20250101000000_a.sql": [
        "-- Enable RLS on storage.objects",
        "ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;",
        "INSERT INTO public.user_roles (user_id, role) VALUES ('3f2c9a1e-1b2c-4d5e-8f90-1234567890ab', 'admin');",
        "INSERT INTO public.categories (name) VALUES ('Shoes');",
      ].join("\n"),
    });
    const problems = migrationProblems(dir);
    expect(problems.map((item) => item.problem)).toEqual([
      expect.stringContaining("storage.objects"),
      expect.stringContaining("fixed id"),
    ]);
  });

  it("finds cached hosted-project versions and a .env the Supabase CLI can't read", () => {
    const dir = repo({
      "supabase/.temp/storage-version": "iceberg-catalog-ids",
      ".env": '//VITE_SUPABASE_URL="https://x.supabase.co"\n',
    });
    expect(migrationProblems(dir).map((item) => item.file)).toEqual(["supabase/.temp", ".env"]);
  });

  it("finds nothing in a clean repo", () => {
    const dir = repo({
      "supabase/migrations/20250101000000_init.sql":
        "create table public.notes (id uuid primary key default gen_random_uuid());",
    });
    expect(migrationProblems(dir)).toEqual([]);
  });
});

describe("explaining a failed supabase start", () => {
  it("says a missing table was probably made in the dashboard, and how to capture it", () => {
    const text = explainStartError(
      'Applying migration 0001_a.sql...\nApplying migration 0002_b.sql...\nERROR: relation "public.profiles" does not exist (SQLSTATE 42P01)',
    );
    expect(text).toContain("migration 0002_b.sql uses relation public.profiles");
    expect(text).toContain("supabase db pull");
  });

  it("explains duplicates and fixed ids, and says nothing for an error it doesn't know", () => {
    expect(explainStartError('ERROR: policy "x" for table "objects" already exists (SQLSTATE 42710)')).toContain(
      "IF NOT EXISTS",
    );
    expect(explainStartError("ERROR: insert or update on table violates foreign key constraint")).toContain(
      "seed.sql",
    );
    expect(explainStartError("something else")).toBeUndefined();
  });
});
