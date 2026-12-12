import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Problems in a repo that stop `supabase start` from rebuilding the database
// from its own migrations. Found by trying ValidationRoom on real Lovable apps:
// most couldn't be rebuilt locally, for a handful of repeated reasons. The ones
// that can be seen without running anything are listed here, each with a fix.
// Others (a table made in the dashboard and never in a migration) only show
// when `supabase start` runs, and `explainStartError` puts those into words.

export interface MigrationProblem {
  file: string;
  problem: string;
  fix: string;
}

const UUID = /'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/i;

function statements(sql: string): string[] {
  return sql
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

export function migrationProblems(appDir: string): MigrationProblem[] {
  const problems: MigrationProblem[] = [];
  const supabaseDir = join(appDir, "supabase");
  const migrationsDir = join(supabaseDir, "migrations");

  const temp = join(supabaseDir, ".temp");
  if (existsSync(temp)) {
    let versions: string[] = [];
    try {
      versions = readdirSync(temp).filter((name) => name.endsWith("-version"));
    } catch {
      versions = [];
    }
    if (versions.length > 0) {
      problems.push({
        file: "supabase/.temp",
        problem:
          "holds version files cached from your hosted project, which can name Supabase images that aren't public",
        fix: "Delete supabase/.temp (it's a cache) and add it to .gitignore.",
      });
    }
  }

  for (const name of [".env", ".env.local"]) {
    const path = join(appDir, name);
    if (!existsSync(path)) {
      continue;
    }
    const text = readFileSync(path, "utf-8");
    if (/^\s*\/\//m.test(text)) {
      problems.push({
        file: name,
        problem: "has a line starting with //, which the Supabase CLI can't read",
        fix: `Use # for comments in ${name}.`,
      });
    }
  }

  if (!existsSync(migrationsDir)) {
    return problems;
  }
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();

  const byVersion = new Map<string, string[]>();
  for (const file of files) {
    const version = file.split("_")[0] ?? file;
    byVersion.set(version, [...(byVersion.get(version) ?? []), file]);
  }
  for (const [version, same] of byVersion) {
    if (same.length > 1) {
      problems.push({
        file: same.join(", "),
        problem: `share the version ${version}, and Supabase only records one migration per version`,
        fix: "Rename all but one so each starts with its own timestamp, such as 20260512120000_.",
      });
    }
  }

  for (const file of files) {
    let sql: string;
    try {
      sql = readFileSync(join(migrationsDir, file), "utf-8");
    } catch {
      continue;
    }
    for (const statement of statements(sql)) {
      if (/^alter\s+table\s+(?:"?storage"?\.)"?objects"?\s+enable\s+row\s+level\s+security/i.test(statement)) {
        problems.push({
          file: `supabase/migrations/${file}`,
          problem: "turns on row level security for storage.objects, which only Supabase itself may change",
          fix: "Delete that line: Supabase already has it on.",
        });
      } else if (
        /^insert\s+into/i.test(statement) &&
        UUID.test(statement) &&
        /user_roles|profiles|members|\b(user_id|owner_id|created_by|profile_id|author_id|admin_id)\b/i.test(
          statement,
        )
      ) {
        problems.push({
          file: `supabase/migrations/${file}`,
          problem:
            "inserts a row with a fixed id, often a real user's, which a fresh database doesn't have",
          fix: "Move rows like this to supabase/seed.sql, or remove them.",
        });
      }
    }
  }

  return problems;
}

/** Puts a failed `supabase start` into plain words, for the errors seen most on real apps. */
export function explainStartError(output: string): string | undefined {
  const migration = /Applying migration ([^\s]+\.sql)\.\.\.(?![\s\S]*Applying migration)/.exec(output)?.[1];
  const where = migration === undefined ? "a migration" : `migration ${migration}`;
  if (/relation "[^"]+" does not exist|type "[^"]+" does not exist/.test(output)) {
    const what = /(relation|type) "([^"]+)" does not exist/.exec(output);
    return (
      `${where} uses ${what?.[1] ?? "something"} ${what?.[2] ?? ""} before any migration creates it. ` +
      "It was probably made in the Supabase dashboard or by a migration that isn't in the repo. " +
      "Run `supabase db pull` against your hosted project to capture the current schema as a migration."
    );
  }
  if (/already exists \(SQLSTATE 42710\)|already exists \(SQLSTATE 42P07\)/.test(output)) {
    return (
      `${where} creates something an earlier migration already created. Make it conditional ` +
      "(CREATE ... IF NOT EXISTS, or DROP POLICY IF EXISTS before CREATE POLICY)."
    );
  }
  if (/violates foreign key constraint/.test(output)) {
    return (
      `${where} inserts a row that points at a user or row that doesn't exist in a fresh database. ` +
      "Move rows like this to supabase/seed.sql, or remove them."
    );
  }
  if (/duplicate key value violates unique constraint "schema_migrations_pkey"/.test(output)) {
    return "Two migration files share a version. Give each its own timestamp at the start of its name.";
  }
  if (/must be owner of table objects/.test(output)) {
    return `${where} changes storage.objects, which only Supabase itself may change. Delete that statement.`;
  }
  return undefined;
}
