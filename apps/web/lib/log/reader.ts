import type { Receipt } from "@validationroom/core/types";

import type { PassportRun } from "../passport";
import { GENESIS_HASH, verifyChain, type ChainCheck, type LogEntry } from "./chain";

// What the site's pages read from the log. A row is about 17 KB with its
// signature bundle, so no page reads the table: each asks for its own rows and
// columns, and the answers are cached. Checking the hash chain does need every
// row, so the log is checked in blocks. A full block never changes and is read
// again once a day; the last one is read again when the log grows.

/** Cleared when a receipt is published. */
export const RECEIPT_LOG_TAG = "receipt-log";

/** Rows in one block of the chain check. */
export const BLOCK_ROWS = 25;

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export interface LogTip {
  seq: number;
  entryHash: string;
  count: number;
}

export interface NewestReceipt {
  seq: number;
  commit: string;
}

export interface RuleHistoryRow {
  seq: number;
  repo: string;
  commit: string;
  results: Receipt["results"];
}

/** The reads the pages need, each for no more rows and columns than it uses. */
export interface LogSource {
  get(id: string): Promise<LogEntry | undefined>;
  /** The last entry and how many there are, or undefined for an empty log. */
  tip(): Promise<LogTip | undefined>;
  /** `size` entries in order, starting `offset` from the first. */
  block(offset: number, size: number, upToSeq?: number): Promise<LogEntry[]>;
  newest(repo: string): Promise<NewestReceipt | undefined>;
  runs(repo: string): Promise<PassportRun[]>;
  latestRun(repo: string): Promise<PassportRun | undefined>;
  ruleHistory(): Promise<RuleHistoryRow[]>;
}

/** Next's `unstable_cache`, or a stand-in for it in tests. Results must survive JSON. */
export type Cache = <Args extends unknown[], Result>(
  read: (...args: Args) => Promise<Result>,
  key: string[],
  options: { revalidate: number; tags?: string[] },
) => (...args: Args) => Promise<Result>;

export interface ChainState extends ChainCheck {
  /** When the block read longest ago was read. Nothing here is newer than it says. */
  checkedAt: string;
}

interface BlockCheck {
  /** The hash the first entry links back to, or undefined when no rows came back. */
  first?: { seq: number; id: string; prevHash: string };
  check: ChainCheck;
  ids: string[];
  checkedAt: string;
}

export interface LogReader {
  receipt(id: string): Promise<LogEntry | undefined>;
  /** The state of the whole chain, at least as far as `seq`. */
  chain(seq?: number): Promise<ChainState>;
  newest(repo: string): Promise<NewestReceipt | undefined>;
  runs(repo: string): Promise<PassportRun[]>;
  latestRun(repo: string): Promise<PassportRun | undefined>;
  ruleHistory(): Promise<RuleHistoryRow[]>;
}

/** Thrown inside the cache so that "not there" is never what gets kept. */
class NotInLogError extends Error {}

/** Longer than any id a run makes. */
const MAX_ID = 100;

export function createLogReader(
  source: LogSource,
  cache: Cache,
  now: () => Date = () => new Date(),
): LogReader {
  const receipt = cache(
    async (id: string) => {
      const entry = await source.get(id);
      if (entry === undefined) {
        throw new NotInLogError(id);
      }
      return entry;
    },
    ["log-receipt-v1"],
    { revalidate: WEEK },
  );

  const tip = cache(async () => (await source.tip()) ?? null, ["log-tip-v1"], {
    revalidate: HOUR,
    tags: [RECEIPT_LOG_TAG],
  });

  // The arguments are part of the cache key. A full block has only its number.
  // The last one also has the log's tip, so a longer log can't get an old answer.
  const checkBlock = cache(
    async (index: number, last: { seq: number; entryHash: string } | null): Promise<BlockCheck> => {
      const entries = await source.block(index * BLOCK_ROWS, BLOCK_ROWS, last?.seq);
      const [first] = entries;
      return {
        ...(first === undefined
          ? {}
          : { first: { seq: first.seq, id: first.id, prevHash: first.prevHash } }),
        check: verifyChain(entries, first?.prevHash),
        ids: entries.map((entry) => entry.id),
        checkedAt: now().toISOString(),
      };
    },
    ["log-block-v1", String(BLOCK_ROWS)],
    { revalidate: DAY },
  );

  const newest = cache(async (repo: string) => (await source.newest(repo)) ?? null, ["log-newest-v1"], {
    revalidate: HOUR,
    tags: [RECEIPT_LOG_TAG],
  });
  const runs = cache((repo: string) => source.runs(repo), ["log-runs-v1"], {
    revalidate: HOUR,
    tags: [RECEIPT_LOG_TAG],
  });
  const latestRun = cache(
    async (repo: string) => (await source.latestRun(repo)) ?? null,
    ["log-latest-run-v1"],
    { revalidate: HOUR, tags: [RECEIPT_LOG_TAG] },
  );

  return {
    async receipt(id) {
      if (id.length > MAX_ID) {
        return undefined;
      }
      try {
        return await receipt(id);
      } catch (error) {
        if (error instanceof NotInLogError) {
          return undefined;
        }
        throw error;
      }
    },

    async chain(seq = 0) {
      let end = await tip();
      if (end === null || end.seq < seq) {
        end = (await source.tip()) ?? null;
      }
      if (end === null) {
        return { ok: true, head: GENESIS_HASH, count: 0, checkedAt: now().toISOString() };
      }
      const { count, entryHash, seq: lastSeq } = end;
      const total = Math.ceil(count / BLOCK_ROWS);
      const blocks = await Promise.all(
        Array.from({ length: total }, (_, index) =>
          checkBlock(index, index === total - 1 ? { seq: lastSeq, entryHash } : null),
        ),
      );
      return joinBlocks(blocks, end);
    },

    newest: async (repo) => (await newest(repo)) ?? undefined,
    runs,
    latestRun: async (repo) => (await latestRun(repo)) ?? undefined,
    ruleHistory: () => source.ruleHistory(),
  };
}

/** Each block adds up by itself; this checks that they join, and end where the log does. */
function joinBlocks(blocks: readonly BlockCheck[], end: LogTip): ChainState {
  const checkedAt = blocks.map((block) => block.checkedAt).sort()[0]!;
  const seen = new Set<string>();
  let head = GENESIS_HASH;
  const broken = (seq: number, id: string, reason: string): ChainState => ({
    ok: false,
    head,
    count: end.count,
    brokenAt: { seq, id, reason },
    checkedAt,
  });

  for (const { first, check, ids } of blocks) {
    if (first !== undefined && first.prevHash !== head) {
      return broken(first.seq, first.id, "the previous hash is not the hash of the entry before it");
    }
    const repeated = ids.find((id) => seen.has(id));
    if (first !== undefined && repeated !== undefined) {
      return broken(first.seq, repeated, "the id appears twice in the log");
    }
    ids.forEach((id) => seen.add(id));
    if (check.brokenAt !== undefined) {
      head = check.head;
      return broken(check.brokenAt.seq, check.brokenAt.id, check.brokenAt.reason);
    }
    if (first !== undefined) {
      head = check.head;
    }
  }

  if (head !== end.entryHash || seen.size !== end.count) {
    return broken(end.seq, "the last entry", "entries before it are missing");
  }
  return { ok: true, head, count: end.count, checkedAt };
}
