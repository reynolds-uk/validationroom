import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { splitSql } from "./split.js";

// Statements built from pieces that hide semicolons in every way Postgres
// allows. Splitting their join must give them back unchanged.
const piece = fc.oneof(
  fc.constantFrom("select 1", "insert into t values (1)", "create table x (id int)"),
  fc.string({ unit: fc.constantFrom("a", ";", " ", "'", "b") }).map((s) => `'${s.replace(/'/g, "''")}'`),
  fc.string({ unit: fc.constantFrom("a", ";", " ", '"') }).map((s) => `"${s.replace(/"/g, '""')}x"`),
  fc.string({ unit: fc.constantFrom("a", ";", " ", "'", "\n") }).map((s) => `$fn$${s}$fn$`),
  fc.string({ unit: fc.constantFrom("a", ";", " ", "'") }).map((s) => `/* ${s.replace(/\*\//g, "")} */ select 1`),
);

const statement = fc
  .array(piece, { minLength: 1, maxLength: 4 })
  .map((pieces) => `select ${pieces.join(" ")}`);

describe("splitSql (property)", () => {
  it("gives back the statements that were joined", () => {
    fc.assert(
      fc.property(fc.array(statement, { minLength: 1, maxLength: 6 }), (statements) => {
        const sql = statements.join(";\n");
        expect(splitSql(sql).map((part) => part.sql)).toEqual(statements);
      }),
      { numRuns: 500 },
    );
  });
});
