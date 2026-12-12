import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyMigrations,
  migrationFiles,
  rebuildDatabase,
  tablesThatMayDiffer,
  type SqlRunner,
} from "./index.js";
import { splitSql } from "./split.js";

// A tiny stand-in for Postgres that knows the few statements these tests use,
// raises the same error codes, and rolls back a multi-statement run that fails.
function fakeDatabase(): { run: SqlRunner; objects: Set<string>; rows: string[]; log: string[] } {
  let objects = new Set<string>();
  let rows: string[] = [];
  const log: string[] = [];
  const fail = (code: string, message: string): never => {
    throw Object.assign(new Error(message), { code });
  };

  const one = (sql: string): void => {
    const text = sql.trim().toLowerCase();
    let match: RegExpExecArray | null;
    if ((match = /^create table (\w+)/.exec(text))) {
      if (objects.has(`table ${match[1]}`)) fail("42P07", `relation "${match[1]}" already exists`);
      objects.add(`table ${match[1]}`);
    } else if ((match = /^create policy (\w+) on (\w+)/.exec(text))) {
      if (!objects.has(`table ${match[2]}`)) fail("42P01", `relation "${match[2]}" does not exist`);
      if (objects.has(`policy ${match[1]}`)) fail("42710", `policy "${match[1]}" already exists`);
      objects.add(`policy ${match[1]}`);
    } else if ((match = /^drop policy if exists (\w+) on (\w+)/.exec(text))) {
      objects.delete(`policy ${match[1]}`);
    } else if ((match = /^insert into (\w+)/.exec(text))) {
      if (!objects.has(`table ${match[1]}`)) fail("42P01", `relation "${match[1]}" does not exist`);
      if (text.includes("missing-user")) {
        fail("23503", `insert or update on table "${match[1]}" violates foreign key constraint`);
      }
      rows.push(match[1] as string);
    } else if (/^alter table storage\.objects/.test(text)) {
      fail("42501", "must be owner of table objects");
    } else if (/^select broken/.test(text)) {
      fail("XX000", "something else went wrong\nDETAIL: Key (email)=(someone@example.com)");
    } else if (!/^(reset all|rollback|select 1|begin|commit)$/.test(text)) {
      fail("42601", `syntax error at "${text.slice(0, 10)}"`);
    }
  };

  const run: SqlRunner = async (sql) => {
    log.push(sql);
    const parts = splitSql(sql);
    if (parts.length <= 1) {
      one(sql);
      return;
    }
    // Several statements run as one transaction.
    const savedObjects = new Set(objects);
    const savedRows = [...rows];
    try {
      for (const part of parts) one(part.sql);
    } catch (error) {
      objects = savedObjects;
      rows = savedRows;
      throw error;
    }
  };
  return {
    run,
    get objects() {
      return objects;
    },
    get rows() {
      return rows;
    },
    log,
  };
}

function apply(files: Record<string, string>) {
  const db = fakeDatabase();
  const names = Object.keys(files).sort();
  return applyMigrations(names, (file) => files[file] as string, db.run).then((result) => ({
    result,
    db,
  }));
}

describe("applyMigrations", () => {
  it("applies clean migrations whole, in order", async () => {
    const { result, db } = await apply({
      "001_items.sql": "create table items; create policy own on items;",
      "002_rows.sql": "insert into items values (1)",
    });

    expect(result).toEqual({ files: ["001_items.sql", "002_rows.sql"], clean: 2, statements: 0, steps: [] });
    expect([...db.objects].sort()).toEqual(["policy own", "table items"]);
    expect(db.rows).toEqual(["items"]);
  });

  it("skips rows for users that only exist in the hosted project, and keeps the structure", async () => {
    const { result, db } = await apply({
      "001.sql": "create table user_roles; create policy roles_read on user_roles;\ninsert into user_roles values ('missing-user');",
    });

    expect(result.clean).toBe(0);
    expect(result.statements).toBe(2);
    expect(result.steps).toEqual([
      {
        file: "001.sql",
        statement: 3,
        kind: "INSERT",
        table: "public.user_roles",
        outcome: "skipped_data",
        code: "23503",
        error: 'insert or update on table "user_roles" violates foreign key constraint',
      },
    ]);
    expect([...db.objects].sort()).toEqual(["policy roles_read", "table user_roles"]);
    expect(tablesThatMayDiffer(result)).toEqual([]);
  });

  it("leaves something an earlier migration made as it was", async () => {
    const { result } = await apply({
      "001.sql": "create table items; create policy own on items;",
      "002.sql": "create policy own on items; create policy other on items;",
    });

    expect(result.steps).toMatchObject([
      { file: "002.sql", statement: 1, kind: "CREATE POLICY", table: "public.items", outcome: "skipped_exists", code: "42710" },
    ]);
    expect(result.statements).toBe(1);
    expect(tablesThatMayDiffer(result)).toEqual(["public.items"]);
  });

  it("skips changes only Supabase may make", async () => {
    const { result } = await apply({
      "001.sql": "create table items; alter table storage.objects enable row level security;",
    });
    expect(result.steps).toMatchObject([
      { kind: "ALTER TABLE", table: "storage.objects", outcome: "skipped_not_allowed", code: "42501" },
    ]);
    expect(tablesThatMayDiffer(result)).toEqual([]);
  });

  it("retries statements that need something a later migration creates", async () => {
    const { result, db } = await apply({
      "001.sql": "create policy early on profiles; insert into profiles values (1); select 1;",
      "002.sql": "create table profiles",
    });

    expect(result.steps).toMatchObject([
      { file: "001.sql", statement: 1, kind: "CREATE POLICY", table: "public.profiles", outcome: "applied_late" },
      { file: "001.sql", statement: 2, kind: "INSERT", outcome: "applied_late" },
    ]);
    expect(result.steps[0]).not.toHaveProperty("error");
    expect([...db.objects].sort()).toEqual(["policy early", "table profiles"]);
    expect(tablesThatMayDiffer(result)).toEqual(["public.profiles"]);
  });

  it("reports what never applied, with the error's first line only", async () => {
    const { result } = await apply({
      "001.sql": "create policy p on dashboard_table; select broken; select 1;",
    });

    expect(result.steps).toEqual([
      {
        file: "001.sql",
        statement: 1,
        kind: "CREATE POLICY",
        table: "public.dashboard_table",
        outcome: "not_applied",
        code: "42P01",
        error: 'relation "dashboard_table" does not exist',
      },
      {
        file: "001.sql",
        statement: 2,
        kind: "SELECT",
        outcome: "not_applied",
        code: "XX000",
        error: "something else went wrong",
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("example.com");
  });

  it("ignores the file's own transaction control when it has to split it", async () => {
    const { result, db } = await apply({
      "001.sql": "begin; create table items; insert into items values ('missing-user'); commit;",
    });
    expect(result.steps.map((step) => step.kind)).toEqual(["INSERT"]);
    expect(db.objects.has("table items")).toBe(true);
    expect(db.log).not.toContain("begin");
  });

  it("resets session settings before each file", async () => {
    const { db } = await apply({ "001.sql": "select 1", "002.sql": "select 1" });
    expect(db.log.filter((sql) => sql === "RESET ALL")).toHaveLength(2);
  });

  it("leaves out a failed statement when a later migration drops or replaces its object", async () => {
    const { result, db } = await apply({
      "001.sql": "create policy old on later; select 1;",
      "002.sql": "create table later; drop policy if exists old on later; create policy newer on later;",
    });
    expect(result.steps).toMatchObject([
      { file: "001.sql", statement: 1, kind: "CREATE POLICY", outcome: "skipped_superseded", code: "42P01" },
    ]);
    expect([...db.objects].sort()).toEqual(["policy newer", "table later"]);
    expect(tablesThatMayDiffer(result)).toEqual([]);
  });

  it("classifies a retried statement by its final error", async () => {
    const files: Record<string, string> = {
      "001.sql": "insert into later values ('missing-user'); select 1;",
      "002.sql": "create table later",
    };
    const db = fakeDatabase();
    const result = await applyMigrations(Object.keys(files).sort(), (file) => files[file] as string, db.run);
    expect(result.steps).toMatchObject([{ file: "001.sql", kind: "INSERT", outcome: "skipped_data", code: "23503" }]);
  });
});

describe("migrationFiles", () => {
  it("lists .sql files in the order Supabase applies them", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-migrations-"));
    try {
      writeFileSync(join(dir, "20250102_b.sql"), "");
      writeFileSync(join(dir, "20250101_a.sql"), "");
      writeFileSync(join(dir, "notes.md"), "");
      expect(migrationFiles(dir)).toEqual(["20250101_a.sql", "20250102_b.sql"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(migrationFiles(join(dir, "missing"))).toEqual([]);
  });
});

describe("rebuildDatabase", () => {
  it("refuses a database that isn't on this machine", async () => {
    await expect(
      rebuildDatabase({ dbUrl: "postgresql://postgres:pw@db.example.com:5432/postgres", migrationsDir: "." }),
    ).rejects.toThrow();
  });
});
