import type { Receipt } from "@validationroom/core/types";
import { canonicalJson, type SigstoreBundle } from "@validationroom/sign";

import { computeEntryHash, GENESIS_HASH, type LogEntry, type LogEntryContent } from "./chain";

/** Another append took the head first. Re-read it and try again. */
export class ChainConflictError extends Error {
  constructor() {
    super("Another entry was appended to the log at the same time.");
    this.name = "ChainConflictError";
  }
}

/** An entry with this id already exists with different content. */
export class DuplicateIdError extends Error {
  constructor(id: string) {
    super(`The log already has a different entry with id ${id}.`);
    this.name = "DuplicateIdError";
  }
}

/** An entry ready to store: its content plus the hash computed over it. */
export type LogEntryDraft = LogEntryContent & { entryHash: string };

/** The raw storage an append needs. Both the memory and Supabase stores implement it. */
export interface EntryStore {
  get(id: string): Promise<LogEntry | undefined>;
  /** The latest entry's hash and seq (seq 0 and the genesis hash when empty). */
  head(): Promise<{ prevHash: string; seq: number }>;
  /**
   * Inserts one entry. Must throw ChainConflictError when another entry already
   * has the same prevHash, and DuplicateIdError when the id exists.
   */
  insert(draft: LogEntryDraft): Promise<LogEntry>;
  list(): Promise<LogEntry[]>;
}

export interface AppendResult {
  entry: LogEntry;
  /** False when an identical entry was already in the log. */
  created: boolean;
}

/**
 * Appends a receipt to the chain. Two appends that read the same head cannot
 * both insert, because prev_hash is unique, so the loser simply re-reads the
 * head and tries again. An identical receipt (same id and content) returns the
 * existing entry; a different receipt with the same id is refused.
 */
export async function appendReceipt(
  store: EntryStore,
  receipt: Receipt,
  options: { bundle: SigstoreBundle; identity: string; now?: Date; maxAttempts?: number },
): Promise<AppendResult> {
  const id = receipt.run.id;
  const existing = await store.get(id);
  if (existing !== undefined) {
    if (
      existing.commit !== receipt.subject.commit ||
      canonicalJson(existing.receipt) !== canonicalJson(receipt)
    ) {
      throw new DuplicateIdError(id);
    }
    return { entry: existing, created: false };
  }

  const now = options.now ?? new Date();
  const maxAttempts = options.maxAttempts ?? 5;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const head = await store.head();
    const content: LogEntryContent = {
      id,
      repo: receipt.subject.repo,
      commit: receipt.subject.commit,
      receipt,
      bundle: options.bundle,
      identity: options.identity,
      prevHash: head.prevHash,
      createdAt: now.toISOString(),
    };
    const entryHash = computeEntryHash(content);
    try {
      const entry = await store.insert({ ...content, entryHash });
      return { entry, created: true };
    } catch (error) {
      if (error instanceof ChainConflictError) {
        continue;
      }
      if (error instanceof DuplicateIdError) {
        const raced = await store.get(id);
        if (
          raced !== undefined &&
          raced.commit === receipt.subject.commit &&
          canonicalJson(raced.receipt) === canonicalJson(receipt)
        ) {
          return { entry: raced, created: false };
        }
      }
      throw error;
    }
  }
  throw new Error("The log kept changing under this append. Try again.");
}

/** A store in memory, for tests. It enforces the same uniqueness as the table. */
export class MemoryEntryStore implements EntryStore {
  private entries: LogEntry[] = [];
  private nextSeq = 1;

  constructor(seed: LogEntry[] = []) {
    this.entries = [...seed].sort((left, right) => left.seq - right.seq);
    this.nextSeq = (this.entries.at(-1)?.seq ?? 0) + 1;
  }

  async get(id: string): Promise<LogEntry | undefined> {
    return this.entries.find((entry) => entry.id === id);
  }

  async head(): Promise<{ prevHash: string; seq: number }> {
    const last = this.entries.at(-1);
    return last === undefined
      ? { prevHash: GENESIS_HASH, seq: 0 }
      : { prevHash: last.entryHash, seq: last.seq };
  }

  async insert(content: LogEntryDraft): Promise<LogEntry> {
    if (this.entries.some((entry) => entry.id === content.id)) {
      throw new DuplicateIdError(content.id);
    }
    if (this.entries.some((entry) => entry.prevHash === content.prevHash)) {
      throw new ChainConflictError();
    }
    const entry: LogEntry = { ...content, seq: this.nextSeq };
    this.nextSeq += 1;
    this.entries.push(entry);
    return entry;
  }

  async list(): Promise<LogEntry[]> {
    return [...this.entries];
  }
}
