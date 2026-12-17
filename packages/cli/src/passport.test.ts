import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core";
import {
  contractChange,
  currentStatus,
  evaluatePolicy,
  githubSlug,
  loadPassport,
  recordRun,
  renderPassport,
} from "./passport.js";
import { makeStyle } from "./style.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function receipt(runId: string, commit: string, failed: number, at: string): Receipt {
  return {
    subject: {
      repo: "https://github.com/acme/expenses.git",
      commit,
      schema_hash: "s",
      contract_hash: "c",
      target: "local",
    },
    run: { id: runId, at, runner: "local", duration_s: 3 },
    independence: {
      builder_vendor: "unknown",
      builder_vendor_source: "unknown",
      models: [],
      cross_vendor: false,
    },
    plugins: [],
    results: [],
    summary: {
      proven_fail: failed,
      not_reproduced: 3,
      advisory: 0,
      not_tested: 0,
      not_applicable: 0,
    },
    valid_while: "",
    expires_at: "",
    spec_version: "0.1",
    methodology: "vr-core/0.2",
  };
}

const APP = { name: "expenses", repo: "https://github.com/acme/expenses.git" };

describe("evaluatePolicy", () => {
  it("always fails a proven failure", () => {
    const result = evaluatePolicy(undefined, [{ rule: "r", outcome: "proven_fail" }], undefined);
    expect(result).toEqual({ passed: false, reasons: ["1 rule failed"] });
  });

  it("fails untested rules and thin coverage only when the policy asks", () => {
    const results = [{ rule: "r", outcome: "not_tested" as const }];
    const coverage = { tables: ["a", "b"], covered: ["a"], uncovered: ["b"] };
    expect(evaluatePolicy(undefined, results, coverage).passed).toBe(true);
    expect(
      evaluatePolicy({ fail_on_not_tested: true, min_coverage: 1 }, results, coverage).reasons,
    ).toEqual(["1 rule wasn't tested", "rules cover 1 of 2 tables, below the policy's 100%"]);
  });
});

describe("passport", () => {
  it("appends runs and never rewrites earlier ones", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-passport-"));
    dirs.push(dir);
    const path = join(dir, "passport.json");
    recordRun(path, APP, receipt("run1", "aaa", 1, "2026-12-10T10:00:00Z"), "one", {
      passed: false,
      reasons: ["1 rule failed"],
    }, undefined, false);
    const first = readFileSync(path, "utf-8");
    recordRun(path, APP, receipt("run2", "bbb", 0, "2026-12-11T10:00:00Z"), "two", {
      passed: true,
      reasons: [],
    }, undefined, true);
    const passport = loadPassport(path);
    expect(passport?.entries.map((entry) => entry.run_id)).toEqual(["run1", "run2"]);
    expect(JSON.parse(first).entries[0]).toEqual(passport?.entries[0]);
    expect(passport?.entries[1]?.signed).toBe(true);
  });

  it("knows when the latest run is passing, stale or expired", () => {
    const passport = {
      version: 1 as const,
      app: APP,
      entries: [
        {
          run_id: "r",
          at: "2026-12-11T10:00:00Z",
          commit: "bbb",
          target: "local" as const,
          methodology: "vr-core/0.2",
          contract_hash: "c",
          receipt_sha256: "x",
          signed: false,
          summary: receipt("r", "bbb", 0, "").summary,
          policy: { passed: true, reasons: [] },
        },
      ],
    };
    const today = new Date("2026-12-12T10:00:00Z");
    expect(currentStatus(passport, "bbb", today).status).toBe("passing");
    expect(currentStatus(passport, "ccc", today).status).toBe("stale");
    expect(currentStatus(passport, "bbb", new Date("2027-01-20T10:00:00Z")).status).toBe(
      "expired",
    );
  });

  it("prints the record, the limits and the badge", () => {
    const passport = {
      version: 1 as const,
      app: { ...APP, owner: "Finance team" },
      entries: [],
    };
    const text = renderPassport(passport, undefined, makeStyle(false)).join("\n");
    expect(text).toContain("Owner  Finance team (declared)");
    expect(text).toContain("What it doesn't show");
    expect(text).toContain("https://validationroom.com/p/acme/expenses/badge.svg");
  });

  it("reads GitHub slugs from remotes", () => {
    expect(githubSlug("git@github.com:acme/expenses.git")).toBe("acme/expenses");
    expect(githubSlug("https://github.com/acme/expenses")).toBe("acme/expenses");
    expect(githubSlug("github.com/acme/expenses")).toBe("acme/expenses");
    expect(githubSlug("local")).toBeUndefined();
  });
});

describe("contractChange", () => {
  it("says so when the contract isn't the one the last run used, and only then", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-passport-"));
    dirs.push(dir);
    const path = join(dir, "passport.json");
    const first = receipt("vr_1", "a".repeat(40), 0, "2026-12-17T10:00:00.000Z");
    expect(contractChange(loadPassport(path), first)).toBeUndefined();
    recordRun(path, { name: "x", repo: "local" }, first, "{}", { passed: true, reasons: [] }, undefined, false);
    expect(contractChange(loadPassport(path), first)).toBeUndefined();
    const second = receipt("vr_2", "a".repeat(40), 0, "2026-12-18T10:00:00.000Z");
    second.subject.contract_hash = "different";
    expect(contractChange(loadPassport(path), second)).toContain(
      "The contract changed since the last run (2026-12-17).",
    );
  });
});
