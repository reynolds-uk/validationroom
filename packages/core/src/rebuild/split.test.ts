import { describe, expect, it } from "vitest";
import { isBlankSql, splitSql, stripComments } from "./split.js";

const texts = (sql: string): string[] => splitSql(sql).map((statement) => statement.sql);

describe("splitSql", () => {
  it("splits on semicolons and drops empty statements", () => {
    expect(texts("create table a (id int);\n\n;select 1;  ")).toEqual([
      "create table a (id int)",
      "select 1",
    ]);
  });

  it("keeps semicolons inside strings, identifiers and comments", () => {
    expect(
      texts(`insert into t values ('a;b', 'it''s; fine');
select "odd;name" from t; -- a comment; with a semicolon
/* block; /* nested; */ still comment; */ select 2;`),
    ).toEqual([
      "insert into t values ('a;b', 'it''s; fine')",
      'select "odd;name" from t',
      "-- a comment; with a semicolon\n/* block; /* nested; */ still comment; */ select 2",
    ]);
  });

  it("reads backslash escapes only in E'' strings", () => {
    expect(texts("select E'a\\';b'; select 'c\\'; select 3;")).toEqual([
      "select E'a\\';b'",
      "select 'c\\'",
      "select 3",
    ]);
  });

  it("keeps dollar-quoted function bodies whole", () => {
    const fn = `create function f() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$`;
    const tagged = `do $body$ begin perform 1; end $body$`;
    expect(texts(`${fn};\n${tagged};\nselect $1;`)).toEqual([fn, tagged, "select $1"]);
  });

  it("keeps BEGIN ATOMIC bodies whole, including CASE ... END inside them", () => {
    const fn = `create function g(x int) returns int language sql begin atomic
  select case when x > 0 then 1 else 0 end;
  select 2;
end`;
    expect(texts(`${fn}; select 3;`)).toEqual([fn, "select 3"]);
  });

  it("records where each statement starts", () => {
    const sql = "select 1;\n  select 2;";
    const parts = splitSql(sql);
    expect(parts.map((part) => sql.slice(part.offset, part.offset + part.sql.length))).toEqual([
      "select 1",
      "select 2",
    ]);
  });

  it("treats a $ inside a word as part of the word", () => {
    expect(texts("select a$b from t; select 2;")).toEqual(["select a$b from t", "select 2"]);
  });

  it("copes with unterminated quotes and comments at the end", () => {
    expect(texts("select 'open")).toEqual(["select 'open"]);
    expect(texts('select "open')).toEqual(['select "open']);
    expect(texts("select $$ open")).toEqual(["select $$ open"]);
    expect(texts("select 1; /* open")).toEqual(["select 1"]);
    expect(texts("select 1; -- trailing")).toEqual(["select 1"]);
  });
});

describe("stripComments and isBlankSql", () => {
  it("removes comments but not quoted text", () => {
    expect(stripComments("select '--not' -- yes\n")).toBe("select '--not'  ");
    expect(isBlankSql("  -- only a comment\n/* and this */ ")).toBe(true);
    expect(isBlankSql("select 1")).toBe(false);
  });
});
