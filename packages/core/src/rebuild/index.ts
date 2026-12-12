import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { assertLoopbackUrl } from "../loopback.js";
import { describeStatement, objectEvent, type StatementSummary } from "./describe.js";
import { splitSql } from "./split.js";

export * from "./describe.js";
export * from "./split.js";

// Builds the local database from an app's migrations when they don't replay
// cleanly on a fresh database, which is common for apps built with AI tools:
// a migration inserts a row for a user that only exists in the hosted project,
// creates a policy an earlier migration already made, or uses a table that was
// made in the dashboard. `supabase start` stops at the first such error.
//
// Each migration file is tried whole first, in one transaction, the way the
// Supabase CLI applies it. Only if that fails is the file applied statement by
// statement, and each statement that fails is handled by what went wrong:
// rows that can't be inserted are skipped (they are data, not structure, and
// ValidationRoom makes its own test rows); something that already exists is
// left as the earlier migration made it; a change only Supabase may make is
// skipped; anything else is retried after the later migrations, in case it
// depends on something they create. Everything that didn't apply as written
// is recorded, so the report can say where the local copy may differ.

export type RebuildOutcome =
  /** A row insert or change that failed; the database's structure is unaffected. */
  | "skipped_data"
  /** It creates something an earlier migration already created. */
  | "skipped_exists"
  /** A change only Supabase itself may make (such as to storage.objects). */
  | "skipped_not_allowed"
  /** It failed in place, and a later migration drops or replaces what it creates. */
  | "skipped_superseded"
  /** It failed in place but worked after the later migrations ran. */
  | "applied_late"
  /** It never applied. */
  | "not_applied";

export interface RebuildStep {
  /** The migration file, relative to supabase/migrations. */
  file: string;
  /** Its position in the file, counting from 1. */
  statement: number;
  kind: string;
  table?: string;
  outcome: RebuildOutcome;
  /** Postgres's error code (SQLSTATE), when there was an error. */
  code?: string;
  /** The first line of Postgres's error message, without its detail (which can hold values). */
  error?: string;
}

export interface RebuildResult {
  /** Migration files read, in the order applied. */
  files: string[];
  /** Files applied whole, exactly as written. */
  clean: number;
  /** Statements applied, counting those in clean files only when they had to be split. */
  statements: number;
  steps: RebuildStep[];
  /**
   * True when the database already had the app's tables (Supabase restored it
   * from the last time it ran), so nothing was applied.
   */
  reused?: boolean;
}

/** Runs SQL on one connection and throws Postgres's error (with its code) on failure. */
export type SqlRunner = (sql: string) => Promise<void>;

const EXISTS = new Set(["42710", "42P07", "42723", "42P06", "42701", "42P04", "42P16"]);
const NOT_ALLOWED = new Set(["42501"]);

interface PgError {
  code?: string;
  message?: string;
}

function errorOf(error: unknown): { code?: string; message: string } {
  const pg = error as PgError;
  const message = (pg?.message ?? String(error)).split("\n")[0]?.slice(0, 200) ?? "";
  return { ...(typeof pg?.code === "string" ? { code: pg.code } : {}), message };
}

function classify(summary: StatementSummary, code: string | undefined): RebuildOutcome | "retry" {
  if (code !== undefined && EXISTS.has(code)) {
    return "skipped_exists";
  }
  if (code !== undefined && NOT_ALLOWED.has(code)) {
    return "skipped_not_allowed";
  }
  if (summary.data) {
    // A missing table means the insert may work once a later migration creates it.
    return code === "42P01" ? "retry" : "skipped_data";
  }
  return "retry";
}

interface Pending {
  file: string;
  index: number;
  /** Where it comes in the whole history, to compare with later statements. */
  order: number;
  sql: string;
  summary: StatementSummary;
  code?: string;
  error: string;
}

/** The .sql files in a migrations folder, in the order Supabase applies them. */
export function migrationFiles(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Applies migrations through `run`, tolerating the errors common in real apps'
 * migration histories. `read` returns a file's SQL.
 */
export async function applyMigrations(
  files: string[],
  read: (file: string) => string,
  run: SqlRunner,
): Promise<RebuildResult> {
  const steps: RebuildStep[] = [];
  const pending: Pending[] = [];
  let clean = 0;
  let statements = 0;

  // Every named object each statement creates or drops, in order, so a failed
  // statement isn't applied late on top of a later migration's version.
  const events: { order: number; key: string }[] = [];
  const split = new Map<string, ReturnType<typeof splitSql>>();
  let order = 0;
  for (const file of files) {
    const parts = splitSql(read(file));
    split.set(file, parts);
    for (const part of parts) {
      order += 1;
      const event = objectEvent(part.sql);
      if (event !== undefined) {
        events.push({ order, key: event.key });
      }
    }
  }
  const firstOrder = new Map<string, number>();
  order = 0;
  for (const file of files) {
    firstOrder.set(file, order);
    order += split.get(file)?.length ?? 0;
  }

  const step = (item: Omit<Pending, "sql" | "order">, outcome: RebuildOutcome): void => {
    steps.push({
      file: item.file,
      statement: item.index,
      kind: item.summary.kind,
      ...(item.summary.table === undefined ? {} : { table: item.summary.table }),
      outcome,
      ...(item.code === undefined ? {} : { code: item.code }),
      ...(outcome === "applied_late" ? {} : { error: item.error }),
    });
  };

  for (const file of files) {
    const text = read(file);
    // Settings one file makes (search_path and the like) don't carry into the next.
    await run("RESET ALL");
    try {
      await run(text);
      clean += 1;
      continue;
    } catch {
      // The whole file rolled back; apply it statement by statement instead.
      await run("ROLLBACK").catch(() => undefined);
      await run("RESET ALL");
    }

    const parts = split.get(file) ?? splitSql(text);
    for (const [position, part] of parts.entries()) {
      const summary = describeStatement(part.sql);
      if (summary.transaction) {
        continue;
      }
      try {
        await run(part.sql);
        statements += 1;
      } catch (error) {
        const { code, message } = errorOf(error);
        const item = {
          file,
          index: position + 1,
          summary,
          ...(code === undefined ? {} : { code }),
          error: message,
        };
        const outcome = classify(summary, code);
        if (outcome === "retry") {
          pending.push({ ...item, order: (firstOrder.get(file) ?? 0) + position + 1, sql: part.sql });
        } else {
          step(item, outcome);
        }
      }
    }
  }

  // A failed statement whose object a later migration drops or makes again is
  // left out: the later version is the one the live database has.
  for (const item of [...pending]) {
    const event = objectEvent(item.sql);
    if (
      event?.action === "create" &&
      events.some((later) => later.key === event.key && later.order > item.order)
    ) {
      step(item, "skipped_superseded");
      pending.splice(pending.indexOf(item), 1);
    }
  }

  // Retry what failed, in order, until a pass makes no progress.
  let progress = true;
  while (progress && pending.length > 0) {
    progress = false;
    await run("RESET ALL");
    for (const item of [...pending]) {
      try {
        await run(item.sql);
        statements += 1;
        step(item, "applied_late");
        pending.splice(pending.indexOf(item), 1);
        progress = true;
      } catch (error) {
        const { code, message } = errorOf(error);
        item.error = message;
        if (code === undefined) {
          delete item.code;
        } else {
          item.code = code;
        }
        const outcome = classify(item.summary, code);
        if (outcome !== "retry") {
          step(item, outcome);
          pending.splice(pending.indexOf(item), 1);
        }
      }
    }
  }
  for (const item of pending) {
    step(item, "not_applied");
  }

  steps.sort((a, b) => a.file.localeCompare(b.file) || a.statement - b.statement);
  return { files, clean, statements, steps };
}

/**
 * Rebuilds a local Supabase database from an app's migrations folder. The
 * database URL must be on this machine.
 */
export async function rebuildDatabase(options: {
  dbUrl: string;
  migrationsDir: string;
  statementTimeoutMs?: number;
}): Promise<RebuildResult> {
  assertLoopbackUrl(options.dbUrl, "database URL");
  // The timeout is a connection setting, so RESET ALL between files keeps it.
  const client = new Client({
    connectionString: options.dbUrl,
    application_name: "validationroom-rebuild",
    statement_timeout: Math.max(1, Math.round(options.statementTimeoutMs ?? 120_000)),
  });
  await client.connect();
  try {
    const files = migrationFiles(options.migrationsDir);
    // Supabase keeps the database between runs unless it is stopped with
    // --no-backup. Applying migrations on top would only find what exists.
    const existing = await client.query(
      "select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace " +
        "where s.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')",
    );
    if (Number((existing.rows[0] as { n?: number } | undefined)?.n ?? 0) > 0) {
      return { files, clean: 0, statements: 0, steps: [], reused: true };
    }
    const result = await applyMigrations(
      files,
      (file) => readFileSync(join(options.migrationsDir, file), "utf-8"),
      async (sql) => {
        await client.query(sql);
      },
    );
    // PostgREST reads the schema once; tell it the schema changed.
    await client.query("notify pgrst, 'reload schema'");
    return result;
  } finally {
    await client.end();
  }
}

/** Tables whose structure or policies may differ from the app's live database. */
export function tablesThatMayDiffer(result: RebuildResult): string[] {
  const tables = result.steps
    .filter(
      (step) =>
        step.table !== undefined &&
        (step.outcome === "skipped_exists" ||
          step.outcome === "not_applied" ||
          step.outcome === "applied_late") &&
        !["INSERT", "UPDATE", "DELETE", "COPY", "WITH"].includes(step.kind),
    )
    .map((step) => step.table as string);
  return [...new Set(tables)].sort();
}
