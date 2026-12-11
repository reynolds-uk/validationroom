import { describe, expect, it } from "vitest";

import { badgeSvg, buildPassport } from "./passport";
import { samplePassportRepo, samplePassportRuns } from "./sample-passport";

describe("public passport", () => {
  it("is passing when the newest receipt has no failure and hasn't expired", () => {
    const passport = buildPassport(
      samplePassportRepo,
      samplePassportRuns,
      new Date("2026-12-12T00:00:00Z"),
    );
    expect(passport.status).toBe("passing");
    expect(passport.runs.map((run) => run.receipt.summary.proven_fail)).toEqual([0, 1]);
    expect(passport.app.name).toBe("expenses-portal");
  });

  it("is expired after the newest receipt's expiry, and empty without receipts", () => {
    expect(
      buildPassport(samplePassportRepo, samplePassportRuns, new Date("2027-02-01T00:00:00Z"))
        .status,
    ).toBe("expired");
    expect(buildPassport("github.com/a/b", []).status).toBe("none");
  });

  it("draws a badge naming the status", () => {
    expect(badgeSvg("failing")).toContain("ValidationRoom: failing");
  });
});
