import { describe, expect, it } from "vitest";
import { outcomeDifferences } from "./harness.js";

describe("outcomeDifferences", () => {
  it("returns nothing when every rule matches", () => {
    const expected = {
      "expenses-owner-only": "proven_fail" as const,
      "profiles-private": "not_reproduced" as const,
    };

    expect(
      outcomeDifferences(expected, {
        "profiles-private": "not_reproduced",
        "expenses-owner-only": "proven_fail",
      }),
    ).toEqual([]);
  });

  it("names a rule whose outcome differs", () => {
    const problems = outcomeDifferences(
      { "expenses-owner-only": "proven_fail" },
      { "expenses-owner-only": "not_tested" },
    );

    expect(problems).toEqual(["expenses-owner-only: got not_tested, expected proven_fail"]);
  });

  it("names a rule that is missing from the receipt", () => {
    const problems = outcomeDifferences(
      { "receipts-bucket": "not_reproduced" },
      {} as Record<string, undefined>,
    );

    expect(problems).toEqual([
      "receipts-bucket: missing from the receipt, expected not_reproduced",
    ]);
  });

  it("names a rule the receipt returned but the expectation does not cover", () => {
    const problems = outcomeDifferences(
      { "profiles-private": "not_reproduced" },
      { "profiles-private": "not_reproduced", "api-requires-login": "not_reproduced" },
    );

    expect(problems).toEqual(["api-requires-login: unexpected rule in the receipt"]);
  });
});
