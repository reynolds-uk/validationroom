import { describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core/types";
import { INTOTO_STATEMENT_TYPE } from "./statement.js";
import { buildTestResultStatement, TEST_RESULT_PREDICATE_TYPE } from "./test-result.js";

const COMMIT = "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123";

function receipt(outcomes: Record<string, string>, commit = COMMIT): Receipt {
  return {
    subject: {
      repo: "github.com/acme/expenses",
      commit,
      schema_hash: `sha256:${"a".repeat(64)}`,
      contract_hash: `sha256:${"b".repeat(64)}`,
      target: "ci",
    },
    results: Object.entries(outcomes).map(([rule, outcome]) => ({ rule, outcome })),
  } as unknown as Receipt;
}

describe("buildTestResultStatement", () => {
  it("is an in-toto statement about the git commit, with the contract as its configuration", () => {
    const statement = buildTestResultStatement(receipt({ a: "not_reproduced" }), {
      contractName: "validationroom.yaml",
      url: "https://validationroom.com/r/vr_1",
    });
    expect(statement._type).toBe(INTOTO_STATEMENT_TYPE);
    expect(statement.predicateType).toBe(TEST_RESULT_PREDICATE_TYPE);
    expect(statement.subject).toEqual([{ name: "github.com/acme/expenses", digest: { gitCommit: COMMIT } }]);
    expect(statement.predicate.configuration).toEqual([
      { name: "validationroom.yaml", digest: { sha256: "b".repeat(64) } },
    ]);
    expect(statement.predicate.url).toBe("https://validationroom.com/r/vr_1");
    expect(statement.predicate.result).toBe("PASSED");
  });

  it("sorts each rule into failed, passed or warned, and leaves out what wasn't a test", () => {
    const statement = buildTestResultStatement(
      receipt({
        "z-held": "not_reproduced",
        "a-held": "not_reproduced",
        broken: "proven_fail",
        skipped: "not_tested",
        "no-database": "not_applicable",
        "lint-note": "advisory",
      }),
    );
    expect(statement.predicate.failedTests).toEqual(["broken"]);
    expect(statement.predicate.passedTests).toEqual(["a-held", "z-held"]);
    expect(statement.predicate.warnedTests).toEqual(["skipped"]);
    expect(JSON.stringify(statement)).not.toContain("no-database");
    expect(JSON.stringify(statement)).not.toContain("lint-note");
    expect(statement.predicate.result).toBe("FAILED");
  });

  it("is WARNED when a rule couldn't be tested, and when nothing was tested at all", () => {
    expect(buildTestResultStatement(receipt({ a: "not_reproduced", b: "not_tested" })).predicate.result).toBe(
      "WARNED",
    );
    expect(buildTestResultStatement(receipt({ a: "not_applicable" })).predicate.result).toBe("WARNED");
    expect(buildTestResultStatement(receipt({})).predicate.result).toBe("WARNED");
  });

  it("changes when the result, the commit or the contract changes", () => {
    const base = JSON.stringify(buildTestResultStatement(receipt({ a: "not_reproduced" })));
    expect(JSON.stringify(buildTestResultStatement(receipt({ a: "proven_fail" })))).not.toBe(base);
    expect(JSON.stringify(buildTestResultStatement(receipt({ a: "not_reproduced" }, "1".repeat(40))))).not.toBe(base);
    const other = receipt({ a: "not_reproduced" });
    other.subject.contract_hash = `sha256:${"c".repeat(64)}`;
    expect(JSON.stringify(buildTestResultStatement(other))).not.toBe(base);
  });

  it("refuses a receipt with no git commit", () => {
    expect(() => buildTestResultStatement(receipt({ a: "not_reproduced" }, "unknown"))).toThrow(
      "This receipt has no git commit",
    );
  });
});
