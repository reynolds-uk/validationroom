import { describe, expect, it } from "vitest";
import { describeStatement, objectEvent } from "./describe.js";

describe("describeStatement", () => {
  it("names the kind and table of the statements migrations use most", () => {
    const cases: [string, string, string | undefined, boolean][] = [
      ['CREATE POLICY "Own rows" ON public.expenses FOR SELECT USING (true)', "CREATE POLICY", "public.expenses", false],
      ["create policy p on storage.objects for insert with check (true)", "CREATE POLICY", "storage.objects", false],
      ["DROP POLICY IF EXISTS \"x\" ON profiles", "DROP POLICY", "public.profiles", false],
      ["create table if not exists public.items (id uuid)", "CREATE TABLE", "public.items", false],
      ['CREATE TABLE "Mixed"."Case" (id int)', "CREATE TABLE", "Mixed.Case", false],
      ["alter table only public.items enable row level security", "ALTER TABLE", "public.items", false],
      ["create unique index items_idx on public.items (id)", "CREATE INDEX", "public.items", false],
      ["create index on items (id)", "CREATE INDEX", "public.items", false],
      ["create or replace view v as select 1", "CREATE VIEW", "public.v", false],
      ["create trigger t before update on public.items for each row execute function f()", "CREATE TRIGGER", "public.items", false],
      ["drop table if exists old_items", "DROP TABLE", "public.old_items", false],
      ["insert into public.user_roles (user_id) values ('x')", "INSERT", "public.user_roles", true],
      ["update items set a = 1", "UPDATE", "public.items", true],
      ["delete from only items", "DELETE", "public.items", true],
      ["copy items from stdin", "COPY", "public.items", true],
    ];
    for (const [sql, kind, table, data] of cases) {
      const summary = describeStatement(sql);
      expect(summary.kind, sql).toBe(kind);
      expect(summary.table, sql).toBe(table);
      expect(summary.data, sql).toBe(data);
    }
  });

  it("describes other statements by their first words, never their values", () => {
    expect(describeStatement("create or replace function f() returns int as $$ select 1 $$ language sql")).toMatchObject({ kind: "CREATE FUNCTION" });
    expect(describeStatement("create type public.role as enum ('a')").kind).toBe("CREATE TYPE");
    expect(describeStatement("grant select on items to anon").kind).toBe("GRANT");
    expect(describeStatement("-- note\nselect cron.schedule('x')").kind).toBe("SELECT");
    expect(describeStatement("with a as (select 1) insert into t select * from a")).toMatchObject({ kind: "WITH", data: true });
    expect(describeStatement("   ").kind).toBe("STATEMENT");
  });

  it("knows transaction control", () => {
    for (const sql of ["BEGIN", "commit", "START TRANSACTION", "rollback", "end"]) {
      expect(describeStatement(sql).transaction, sql).toBe(true);
    }
    expect(describeStatement("begin atomic select 1; end").transaction).toBe(false);
  });
});

describe("objectEvent", () => {
  it("names what a statement creates or drops, the same way for both", () => {
    expect(objectEvent('CREATE POLICY "Own rows" ON public.items FOR SELECT USING (true)')).toEqual({
      key: "policy:Own rows:public.items",
      action: "create",
    });
    expect(objectEvent('drop policy if exists "Own rows" on items')).toEqual({
      key: "policy:Own rows:public.items",
      action: "drop",
    });
    expect(objectEvent("create trigger on_signup after insert on auth.users for each row execute function f()")).toEqual({
      key: "trigger:on_signup:auth.users",
      action: "create",
    });
    expect(objectEvent("DROP TRIGGER IF EXISTS on_signup ON auth.users")).toEqual({
      key: "trigger:on_signup:auth.users",
      action: "drop",
    });
    expect(objectEvent("create or replace function public.handle_new_user() returns trigger as $$ begin end $$ language plpgsql")).toEqual({
      key: "function:public.handle_new_user",
      action: "create",
    });
    expect(objectEvent("drop function if exists handle_new_user()")).toEqual({
      key: "function:public.handle_new_user",
      action: "drop",
    });
    expect(objectEvent("create or replace view v as select 1")).toEqual({ key: "view:public.v", action: "create" });
    expect(objectEvent("drop materialized view if exists v")).toEqual({ key: "view:public.v", action: "drop" });
    expect(objectEvent("create table if not exists t (id int)")).toEqual({ key: "table:public.t", action: "create" });
    expect(objectEvent("drop table t")).toEqual({ key: "table:public.t", action: "drop" });
    expect(objectEvent("insert into t values (1)")).toBeUndefined();
  });
});

