import { describe, expect, it } from "vitest";

import { computeEntryHash, computeHead, verifyChain, type LogEntry } from "./chain";
import {
  appendReceipt,
  ChainConflictError,
  DuplicateIdError,
  MemoryEntryStore,
  type EntryStore,
} from "./store";
import { append, makeBundle, makeReceipt, REPO_IDENTITY } from "./test-support";

const NOW = new Date("2026-12-11T10:00:00Z");

async function threeEntries(): Promise<{ store: MemoryEntryStore; entries: LogEntry[] }> {
  const store = new MemoryEntryStore();
  for (const id of ["vr_A", "vr_B", "vr_C"]) {
    await append(store, makeReceipt({ id }), { now: NOW });
  }
  return { store, entries: await store.list() };
}

describe("verifyChain", () => {
  it("accepts an unbroken chain and reports its head", async () => {
    const { entries } = await threeEntries();
    const check = verifyChain(entries);
    expect(check.ok).toBe(true);
    expect(check.count).toBe(3);
    expect(check.head).toBe(entries[2]!.entryHash);
    expect(computeHead(entries)).toBe(entries[2]!.entryHash);
    expect(verifyChain([]).head).toBe(computeHead([]));
  });

  it("breaks at a row whose receipt was edited", async () => {
    const { entries } = await threeEntries();
    const tampered = entries.map((entry, index) =>
      index === 1
        ? {
            ...entry,
            receipt: { ...entry.receipt, summary: { ...entry.receipt.summary, proven_fail: 9 } },
          }
        : entry,
    );
    const check = verifyChain(tampered);
    expect(check.ok).toBe(false);
    expect(check.brokenAt?.id).toBe("vr_B");
    expect(check.brokenAt?.reason).toMatch(/entry hash does not match/);
  });

  it("breaks at the next row when a tampered row's hash is recomputed", async () => {
    const { entries } = await threeEntries();
    const edited = {
      ...entries[1]!,
      receipt: { ...entries[1]!.receipt, commit: "changed" },
    };
    // Recompute the edited row's hash so it looks self-consistent.
    const recomputed = { ...edited, entryHash: computeEntryHash(edited) };
    const tampered = [entries[0]!, recomputed, entries[2]!];
    const check = verifyChain(tampered);
    expect(check.ok).toBe(false);
    expect(check.brokenAt?.id).toBe("vr_C");
    expect(check.brokenAt?.reason).toMatch(/previous hash/);
  });

  it("breaks at the row after a deleted entry", async () => {
    const { entries } = await threeEntries();
    const check = verifyChain([entries[0]!, entries[2]!]);
    expect(check.ok).toBe(false);
    expect(check.brokenAt?.id).toBe("vr_C");
  });

  it("rejects a repeated id", async () => {
    const { entries } = await threeEntries();
    const check = verifyChain([...entries, { ...entries[2]!, seq: 99 }]);
    expect(check.ok).toBe(false);
    expect(check.brokenAt?.reason).toMatch(/id appears twice/);
  });
});

describe("appendReceipt", () => {
  it("returns the existing entry for an identical receipt instead of appending it twice", async () => {
    const store = new MemoryEntryStore();
    const first = await appendReceipt(store, makeReceipt(), {
      bundle: makeBundle(makeReceipt()),
      identity: REPO_IDENTITY,
      now: NOW,
    });
    expect(first.created).toBe(true);

    const again = await appendReceipt(store, makeReceipt(), {
      bundle: makeBundle(makeReceipt()),
      identity: REPO_IDENTITY,
      now: NOW,
    });
    expect(again.created).toBe(false);
    expect(again.entry.entryHash).toBe(first.entry.entryHash);
    expect(await store.list()).toHaveLength(1);
  });

  it("refuses a different receipt with the same id", async () => {
    const store = new MemoryEntryStore();
    await append(store, makeReceipt({ id: "vr_A" }), { now: NOW });
    await expect(
      append(store, makeReceipt({ id: "vr_A", commit: "another" }), { now: NOW }),
    ).rejects.toBeInstanceOf(DuplicateIdError);
  });

  it("retries when another append took the head first", async () => {
    const inner = new MemoryEntryStore();
    let conflicts = 1;
    const flaky: EntryStore = {
      get: (id) => inner.get(id),
      head: () => inner.head(),
      list: () => inner.list(),
      insert: async (draft) => {
        if (conflicts > 0) {
          conflicts -= 1;
          throw new ChainConflictError();
        }
        return inner.insert(draft);
      },
    };
    const result = await appendReceipt(flaky, makeReceipt(), {
      bundle: makeBundle(makeReceipt()),
      identity: REPO_IDENTITY,
      now: NOW,
      maxAttempts: 3,
    });
    expect(result.created).toBe(true);
    expect(await inner.list()).toHaveLength(1);
  });

  it("gives up after the last attempt", async () => {
    const inner = new MemoryEntryStore();
    const alwaysConflicts: EntryStore = {
      get: (id) => inner.get(id),
      head: () => inner.head(),
      list: () => inner.list(),
      insert: async () => {
        throw new ChainConflictError();
      },
    };
    await expect(
      appendReceipt(alwaysConflicts, makeReceipt(), {
        bundle: makeBundle(makeReceipt()),
        identity: REPO_IDENTITY,
        now: NOW,
        maxAttempts: 2,
      }),
    ).rejects.toThrow(/kept changing/);
  });
});
