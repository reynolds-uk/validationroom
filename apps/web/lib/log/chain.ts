import type { Receipt } from "@validationroom/core/types";
import { canonicalJson, sha256Hex, type SigstoreBundle } from "@validationroom/sign";

/** The `prev_hash` of the first entry. Nothing links to it. */
export const GENESIS_HASH = `sha256:${"0".repeat(64)}`;

/**
 * One row of the public log. `entryHash` covers everything else in the row
 * plus `prevHash`, so editing any field breaks the chain at that row, and
 * recomputing the hash breaks it at the next row.
 */
export interface LogEntry {
  seq: number;
  id: string;
  repo: string;
  commit: string;
  receipt: Receipt;
  bundle: SigstoreBundle;
  /** The certificate identity that signed the bundle, checked at publish time. */
  identity: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface LogEntryContent {
  id: string;
  repo: string;
  commit: string;
  receipt: Receipt;
  bundle: SigstoreBundle;
  identity: string;
  prevHash: string;
  createdAt: string;
}

/** The fields an entry hash covers, in a fixed order through canonical JSON. */
export function computeEntryHash(content: LogEntryContent): string {
  // A timestamp comes back from Postgres in another but equal form
  // (`…123+00:00` instead of `…123Z`), so it is normalised before hashing.
  const createdAt = new Date(content.createdAt);
  const digest = sha256Hex(
    canonicalJson({
      prev_hash: content.prevHash,
      id: content.id,
      repo: content.repo,
      commit: content.commit,
      identity: content.identity,
      receipt: content.receipt,
      bundle: content.bundle,
      created_at: Number.isNaN(createdAt.getTime()) ? content.createdAt : createdAt.toISOString(),
    }),
  );
  return `sha256:${digest}`;
}

export interface ChainBreak {
  seq: number;
  id: string;
  reason: string;
}

export interface ChainCheck {
  ok: boolean;
  head: string;
  count: number;
  /** The first entry where the chain stops adding up. */
  brokenAt?: ChainBreak;
}

/**
 * Walks the log from the first entry and checks each link: the previous hash
 * must be the one before it, and each entry hash must match the entry's
 * content. Entries are ordered by `seq`, so a deleted row breaks the link
 * after it. A part of the log can be checked by itself by passing the hash it
 * should start from.
 */
export function verifyChain(entries: readonly LogEntry[], start = GENESIS_HASH): ChainCheck {
  const ordered = [...entries].sort((left, right) => left.seq - right.seq);
  let prev = start;
  const ids = new Set<string>();

  for (const entry of ordered) {
    if (ids.has(entry.id)) {
      return {
        ok: false,
        head: prev,
        count: ordered.length,
        brokenAt: { seq: entry.seq, id: entry.id, reason: "the id appears twice in the log" },
      };
    }
    ids.add(entry.id);

    if (entry.prevHash !== prev) {
      return {
        ok: false,
        head: prev,
        count: ordered.length,
        brokenAt: {
          seq: entry.seq,
          id: entry.id,
          reason: "the previous hash is not the hash of the entry before it",
        },
      };
    }

    const expected = computeEntryHash(entry);
    if (entry.entryHash !== expected) {
      return {
        ok: false,
        head: prev,
        count: ordered.length,
        brokenAt: {
          seq: entry.seq,
          id: entry.id,
          reason: "the entry hash does not match the entry's content",
        },
      };
    }

    prev = entry.entryHash;
  }

  return { ok: true, head: prev, count: ordered.length };
}

/** The hash of the last entry, which is what the log head is. */
export function computeHead(entries: readonly LogEntry[]): string {
  if (entries.length === 0) {
    return GENESIS_HASH;
  }
  return [...entries].sort((left, right) => left.seq - right.seq)[entries.length - 1]!.entryHash;
}
