import { describe, expect, it } from "vitest";

import { registry, type RegistryEntry } from "../registry";
import { computeLogStats } from "./stats";
import type { LogEntry } from "./chain";
import type { RuleHistoryRow } from "./reader";
import { MemoryEntryStore } from "./store";
import { append, makeReceipt } from "./test-support";

const NOW = new Date("2026-12-11T10:00:00Z");

/** What the stats query asks the database for. */
function history(entries: LogEntry[]): RuleHistoryRow[] {
  return entries.map(({ seq, repo, commit, receipt }) => ({ seq, repo, commit, results: receipt.results }));
}

describe("computeLogStats", () => {
  it("is all zero for an empty log", () => {
    expect(computeLogStats([], [])).toEqual({
      receipts_published: 0,
      distinct_repos: 0,
      repos_reverified: 0,
      rules_fixed: 0,
      repos_not_ours: 0,
      third_party_plugins: 0,
      npm_downloads: null,
    });
  });

  it("counts receipts, repos and repos verified across commits", async () => {
    const store = new MemoryEntryStore();
    await append(
      store,
      makeReceipt({ id: "vr_A", repo: "github.com/acme/one", commit: "1111111" }),
      { now: NOW },
    );
    await append(
      store,
      makeReceipt({ id: "vr_B", repo: "github.com/acme/one", commit: "2222222" }),
      { now: NOW },
    );
    await append(
      store,
      makeReceipt({ id: "vr_C", repo: "github.com/acme/two", commit: "3333333" }),
      { now: NOW },
    );
    const stats = computeLogStats(history(await store.list()), []);
    expect(stats.receipts_published).toBe(3);
    expect(stats.distinct_repos).toBe(2);
    expect(stats.repos_reverified).toBe(1);
  });

  it("counts a rule as fixed only when its latest outcome moved to not_reproduced", async () => {
    const store = new MemoryEntryStore();
    const results = (outcome: "proven_fail" | "not_reproduced") => [
      { rule: "expenses-owner-only", outcome },
      { rule: "no-public-data", outcome },
    ];
    await append(
      store,
      makeReceipt({
        id: "vr_A",
        repo: "github.com/acme/one",
        commit: "1111111",
        results: results("proven_fail"),
      }),
      { now: NOW },
    );
    await append(
      store,
      makeReceipt({
        id: "vr_B",
        repo: "github.com/acme/one",
        commit: "2222222",
        results: results("not_reproduced"),
      }),
      { now: NOW },
    );
    expect(computeLogStats(history(await store.list()), []).rules_fixed).toBe(2);

    const regressed = new MemoryEntryStore();
    await append(
      regressed,
      makeReceipt({
        id: "vr_C",
        repo: "github.com/acme/two",
        commit: "1111111",
        results: results("proven_fail"),
      }),
      { now: NOW },
    );
    await append(
      regressed,
      makeReceipt({
        id: "vr_D",
        repo: "github.com/acme/two",
        commit: "2222222",
        results: results("not_reproduced"),
      }),
      { now: NOW },
    );
    await append(
      regressed,
      makeReceipt({
        id: "vr_E",
        repo: "github.com/acme/two",
        commit: "3333333",
        results: results("proven_fail"),
      }),
      { now: NOW },
    );
    expect(computeLogStats(history(await regressed.list()), []).rules_fixed).toBe(0);
  });

  it("counts third-party plugins from the registry", () => {
    const thirdParty: RegistryEntry = {
      ...registry[0]!,
      id: "somebody/check",
      firstParty: false,
    };
    const stats = computeLogStats([], [...registry, thirdParty]);
    expect(stats.third_party_plugins).toBe(1);
  });

  it("counts none while every plugin is ours", () => {
    expect(computeLogStats([], registry).third_party_plugins).toBe(0);
  });
});
