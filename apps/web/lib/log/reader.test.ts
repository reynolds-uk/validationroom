import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { statusOf } from "../passport";
import { computeEntryHash, GENESIS_HASH, type LogEntry } from "./chain";
import { BLOCK_ROWS, createLogReader, RECEIPT_LOG_TAG, type Cache } from "./reader";
import { createReadStore } from "./supabase";
import { makeBundle, makeReceipt, REPO_IDENTITY } from "./test-support";

const NOW = new Date("2026-12-30T10:00:00Z");
const REPOS = ["github.com/acme/expenses", "github.com/acme/other"];

function extend(log: LogEntry[], count: number): LogEntry[] {
  const entries = [...log];
  for (let added = 0; added < count; added += 1) {
    const seq = entries.length + 1;
    const repo = REPOS[seq % 2]!;
    const receipt = makeReceipt({ id: `vr_${seq}`, repo, commit: `c${seq}` });
    const content = {
      id: receipt.run.id,
      repo,
      commit: receipt.subject.commit,
      receipt,
      bundle: makeBundle(receipt),
      identity: REPO_IDENTITY,
      prevHash: entries.at(-1)?.entryHash ?? GENESIS_HASH,
      createdAt: new Date(NOW.getTime() + seq * 1000).toISOString(),
    };
    entries.push({ ...content, seq, entryHash: computeEntryHash(content) });
  }
  return entries;
}

/** The receipts table over HTTP, as Supabase serves it, counting what it hands out. */
function database(entries: LogEntry[], maxRows = 1000) {
  const state = { entries, requests: 0, rows: 0, bundles: 0, bytes: 0 };
  const fetcher = async (input: unknown) => {
    const url = new URL(String(input));
    const ask = (name: string) => url.searchParams.get(name);
    let rows = state.entries.map((entry) => ({
      seq: entry.seq,
      id: entry.id,
      repo: entry.repo,
      commit: entry.commit,
      receipt: entry.receipt,
      bundle: entry.bundle,
      identity: entry.identity,
      prev_hash: entry.prevHash,
      entry_hash: entry.entryHash,
      created_at: entry.createdAt,
    }));
    for (const column of ["id", "repo"] as const) {
      const wanted = ask(column);
      if (wanted !== null) {
        rows = rows.filter((row) => `eq.${row[column]}` === wanted);
      }
    }
    const seq = ask("seq");
    if (seq !== null) {
      const [operator, value] = seq.split(".");
      rows = rows.filter((row) => (operator === "gt" ? row.seq > Number(value) : row.seq <= Number(value)));
    }
    const total = rows.length;
    if (ask("order")?.startsWith("seq.desc") === true) {
      rows.reverse();
    }
    const offset = Number(ask("offset") ?? 0);
    rows = rows.slice(offset, offset + Math.min(Number(ask("limit") ?? maxRows), maxRows));
    const columns = (ask("select") ?? "*").split(",");
    const answer = rows.map((row) =>
      columns[0] === "*"
        ? row
        : Object.fromEntries(
            columns.map((column) => {
              const [name, path] = column.includes(":") ? column.split(":") : [column, column];
              const [root, key] = path!.split(/->>?/);
              const value = (row as Record<string, unknown>)[root!];
              return [name, key === undefined ? value : ((value as Record<string, unknown>)[key] ?? null)];
            }),
          ),
    );
    const body = JSON.stringify(answer);
    state.requests += 1;
    state.rows += answer.length;
    state.bundles += columns[0] === "*" ? answer.length : 0;
    state.bytes += body.length;
    return new Response(body, {
      status: 200,
      headers: { "content-type": "application/json", "content-range": `0-${answer.length}/${total}` },
    });
  };
  /** What a piece of work reads. */
  const reads = async (work: () => Promise<unknown>) => {
    const { requests, rows, bundles, bytes } = state;
    await work();
    return {
      requests: state.requests - requests,
      rows: state.rows - rows,
      bundles: state.bundles - bundles,
      bytes: state.bytes - bytes,
    };
  };
  const store = createReadStore(
    { url: "http://127.0.0.1:54321", anonKey: "anon" },
    fetcher as unknown as typeof fetch,
  );
  return { state, store, reads };
}

/** Keeps results as text, as Next's does. */
function memoryCache() {
  const kept = new Map<string, { text: string; tags: string[] }>();
  const cache: Cache =
    (read, key, { tags = [] }) =>
    async (...args) => {
      const name = JSON.stringify([key, args]);
      const hit = kept.get(name);
      if (hit !== undefined) {
        return JSON.parse(hit.text);
      }
      const result = await read(...args);
      kept.set(name, { text: JSON.stringify(result), tags });
      return result;
    };
  const publish = () => {
    for (const [name, { tags }] of kept) {
      if (tags.includes(RECEIPT_LOG_TAG)) {
        kept.delete(name);
      }
    }
  };
  const aDayLater = () => kept.clear();
  return { cache, publish, aDayLater };
}

function site(count: number, maxRows?: number) {
  const db = database(extend([], count), maxRows);
  const memory = memoryCache();
  const log = createLogReader(db.store, memory.cache, () => NOW);
  /** What /r/<id> and /api/verify read. */
  const receiptPage = async (id: string) => {
    const entry = await log.receipt(id);
    await Promise.all([log.chain(entry!.seq), log.newest(entry!.repo)]);
  };
  return { ...db, ...memory, log, receiptPage };
}

describe("what a page reads from the log", () => {
  it("is one row for a receipt, and nothing the second time", async () => {
    const { reads, receiptPage } = site(260);
    await receiptPage("vr_1");
    // Another repository's receipt: its own row, and which of that repo's is newest.
    const other = await reads(() => receiptPage("vr_100"));
    expect([other.rows, other.bundles]).toEqual([2, 1]);
    expect((await reads(() => receiptPage("vr_102"))).rows).toBe(1);
    expect((await reads(() => receiptPage("vr_102"))).requests).toBe(0);
  });

  it("is only the end of the log after a receipt is published", async () => {
    const { state, reads, receiptPage, publish, log } = site(260);
    await receiptPage("vr_1");
    state.entries = extend(state.entries, 1);
    publish();
    const after = await reads(() => receiptPage("vr_261"));
    expect(after.bundles).toBe(1 + (261 % BLOCK_ROWS));
    expect(await log.chain()).toEqual({
      ok: true,
      head: state.entries.at(-1)!.entryHash,
      count: 261,
      checkedAt: NOW.toISOString(),
    });
  });

  it("never includes a bundle or another repository for a passport or a badge", async () => {
    const { reads, log, state } = site(260);
    const passport = await reads(async () => {
      expect(await log.runs(REPOS[0]!)).toHaveLength(130);
    });
    expect([passport.rows, passport.bundles]).toEqual([130, 0]);
    expect(passport.bytes * 5 < JSON.stringify(state.entries).length).toBe(true);
    const badge = await reads(async () => {
      expect(statusOf(await log.latestRun(REPOS[0]!), NOW)).toBe("failing");
    });
    expect([badge.rows, badge.bundles]).toEqual([1, 0]);
    expect((await reads(() => log.latestRun(REPOS[0]!))).requests).toBe(0);
  });

  it("never includes a bundle for the stats", async () => {
    const { reads, log } = site(260);
    const stats = await reads(() => log.ruleHistory());
    expect([stats.rows, stats.bundles]).toEqual([260, 0]);
  });

  it("is asked for through the reader everywhere in the app", () => {
    const app = resolve(dirname(fileURLToPath(import.meta.url)), "../../app");
    const files = readdirSync(app, { recursive: true, encoding: "utf-8" }).filter((file) => /\.tsx?$/.test(file));
    const reading = files.filter((file) => /getReadStore|\.list\(\)/.test(readFileSync(join(app, file), "utf-8")));
    // The daily job's route reads the whole log, and the list of published heads.
    expect(reading.map((file) => relative(".", file))).toEqual([join("api", "log", "head", "route.ts")]);
    const head = readFileSync(join(app, "api/log/head/route.ts"), "utf-8");
    expect(head.slice(0, head.indexOf("export async function POST")).includes(".list()")).toBe(false);
  });
});

describe("checking the chain in blocks", () => {
  it("doesn't miss entries past Supabase's limit", async () => {
    const { log, store } = site(1030, 40);
    expect((await log.chain()).count).toBe(1030);
    expect((await log.chain()).ok).toBe(true);
    expect((await store.list()).length).toBe(1030);
  });

  it("agrees when a block is exactly full, and when the log is empty", async () => {
    expect((await site(BLOCK_ROWS * 2).log.chain()).ok).toBe(true);
    expect(await site(0).log.chain()).toEqual({
      ok: true,
      head: GENESIS_HASH,
      count: 0,
      checkedAt: NOW.toISOString(),
    });
  });

  it("names an edited entry, wherever it is", async () => {
    for (const seq of [1, 30, 60]) {
      const { state, log } = site(60);
      state.entries = state.entries.map((entry) => (entry.seq === seq ? { ...entry, commit: "edited" } : entry));
      const { ok, brokenAt } = await log.chain();
      expect([ok, brokenAt?.id]).toEqual([false, `vr_${seq}`]);
    }
  });

  it("notices a removed entry, first, last in a block or after the rest was cached", async () => {
    for (const seq of [1, 25, 26, 59]) {
      const { state, log } = site(60);
      state.entries = state.entries.filter((entry) => entry.seq !== seq);
      expect((await log.chain()).ok).toBe(false);
    }
    const { state, log, publish } = site(60);
    await log.chain();
    state.entries = extend(state.entries, 1).filter((entry) => entry.seq !== 5);
    publish();
    expect((await log.chain()).ok).toBe(false);
  });

  it("finds an edit to an entry it had already checked, a day later", async () => {
    const { state, log, aDayLater } = site(60);
    expect((await log.chain()).ok).toBe(true);
    state.entries = state.entries.map((entry) => (entry.seq === 5 ? { ...entry, commit: "edited" } : entry));
    aDayLater();
    expect((await log.chain()).brokenAt?.id).toBe("vr_5");
  });

  it("reads on when it is asked about an entry newer than the cache", async () => {
    const { state, log } = site(30);
    await log.chain();
    state.entries = extend(state.entries, 2);
    expect((await log.chain(32)).count).toBe(32);
  });
});

describe("a receipt that isn't in the log", () => {
  it("is looked for again, because it may be published later", async () => {
    const { state, log } = site(3);
    expect(await log.receipt("vr_4")).toBe(undefined);
    state.entries = extend(state.entries, 1);
    expect((await log.receipt("vr_4"))?.seq).toBe(4);
  });
});
