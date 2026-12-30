import type { Outcome } from "@validationroom/core/types";

import type { RegistryEntry } from "../registry";
import type { LogEntry } from "./chain";

/** The public traction metrics from SPEC §14, as far as the log knows them. */
export interface LogStats {
  receipts_published: number;
  distinct_repos: number;
  /** Repos with receipts across two or more commits. */
  /** Repositories that belong to somebody other than ValidationRoom's owner. */
  repos_not_ours: number;
  repos_reverified: number;
  /** Rules whose latest outcome is not_reproduced after an earlier proven_fail. */
  rules_fixed: number;
  /** Not counting our own example plugin. */
  third_party_plugins: number;
  /** npm downloads come from the npm registry, not this log, so it is null here. */
  npm_downloads: number | null;
}

const OURS = /^(?:github\.com\/)?reynolds-uk\//;

function groupByRepo(entries: readonly LogEntry[]): Map<string, LogEntry[]> {
  const groups = new Map<string, LogEntry[]>();
  for (const entry of [...entries].sort((left, right) => left.seq - right.seq)) {
    const key = entry.repo.toLowerCase();
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [entry]);
    } else {
      group.push(entry);
    }
  }
  return groups;
}

/**
 * Counts what the log can answer directly. npm downloads and the registry's
 * third-party count are not in the log; the registry is read for the latter
 * and downloads are left null rather than guessed.
 */
export function computeLogStats(
  entries: readonly LogEntry[],
  registry: readonly RegistryEntry[] = [],
): LogStats {
  const groups = groupByRepo(entries);
  let reposReverified = 0;
  let rulesFixed = 0;

  for (const group of groups.values()) {
    const commits = new Set(group.map((entry) => entry.commit));
    if (commits.size >= 2) {
      reposReverified += 1;
    }

    // For each rule, the outcome history in this repo, oldest first.
    const history = new Map<string, Outcome[]>();
    for (const entry of group) {
      for (const result of entry.receipt.results) {
        const outcomes = history.get(result.rule);
        if (outcomes === undefined) {
          history.set(result.rule, [result.outcome]);
        } else {
          outcomes.push(result.outcome);
        }
      }
    }
    for (const outcomes of history.values()) {
      const latest = outcomes.at(-1);
      if (latest === "not_reproduced" && outcomes.includes("proven_fail")) {
        rulesFixed += 1;
      }
    }
  }

  return {
    receipts_published: entries.length,
    distinct_repos: groups.size,
    repos_not_ours: [...groups.keys()].filter((repo) => !OURS.test(repo)).length,
    repos_reverified: reposReverified,
    rules_fixed: rulesFixed,
    third_party_plugins: registry.filter((entry) => !entry.firstParty && !entry.id.startsWith("example/")).length,
    npm_downloads: null,
  };
}
