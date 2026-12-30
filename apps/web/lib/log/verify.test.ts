import { describe, expect, it } from "vitest";

import { verifyChain, type LogEntry } from "./chain";
import { MemoryEntryStore } from "./store";
import { append, fakeVerifier, makeBundle, makeReceipt, REPO_IDENTITY } from "./test-support";
import { verifyLogEntry, type VerifyLogEntryInput } from "./verify";

const NOW = new Date("2026-12-11T10:00:00Z");

async function oneEntry() {
  const store = new MemoryEntryStore();
  const entry = await append(store, makeReceipt({ id: "vr_A" }), { now: NOW });
  return { store, entry, entries: await store.list() };
}

/** The three things a page reads, taken from a whole log. */
function check(
  { id, entries, ...rest }: { id: string; entries: LogEntry[] } & Pick<VerifyLogEntryInput, "verifier" | "now">,
) {
  const entry = entries.find((candidate) => candidate.id === id)!;
  const newest = entries.filter(({ repo }) => repo === entry.repo).at(-1)!;
  const chain = { ...verifyChain(entries), checkedAt: NOW.toISOString() };
  return verifyLogEntry({ entry, chain, newest, ...rest });
}

describe("verifyLogEntry", () => {
  it("is valid when the chain, signature and expiry all pass", async () => {
    const { entries, entry } = await oneEntry();
    const result = await check({
      id: entry.id,
      entries,
      verifier: fakeVerifier(REPO_IDENTITY),
      now: NOW,
    });
    expect(result.status).toBe("valid");
    expect(result.inclusion.ok).toBe(true);
    expect(result.signature).toEqual({ ok: true, identity: REPO_IDENTITY });
    expect(result.stale).toBe(false);
    expect(result.problems).toEqual([]);
  });

  it("notes that the signature was not checked without a verifier", async () => {
    const { entries, entry } = await oneEntry();
    const result = await check({ id: entry.id, entries, now: NOW });
    expect(result.status).toBe("valid");
    expect(result.signature.ok).toBe(false);
    expect(result.notes.join(" ")).toMatch(/not re-checked/);
  });

  it("is stale when a newer receipt for the repo is at another commit", async () => {
    const store = new MemoryEntryStore();
    const first = await append(store, makeReceipt({ id: "vr_A", commit: "1111111" }), { now: NOW });
    await append(store, makeReceipt({ id: "vr_B", commit: "2222222" }), { now: NOW });
    const entries = await store.list();
    const result = await check({
      id: first.id,
      entries,
      verifier: fakeVerifier(REPO_IDENTITY),
      now: NOW,
    });
    expect(result.status).toBe("stale");
    expect(result.stale).toBe(true);
    expect(result.notes.join(" ")).toMatch(/newer receipt/);
  });

  it("is expired at or after expires_at", async () => {
    const store = new MemoryEntryStore();
    const entry = await append(
      store,
      makeReceipt({ id: "vr_A", expiresAt: "2026-12-10T00:00:00Z" }),
      { now: NOW },
    );
    const result = await check({
      id: entry.id,
      entries: await store.list(),
      verifier: fakeVerifier(REPO_IDENTITY),
      now: NOW,
    });
    expect(result.status).toBe("expired");
    expect(result.expiry.expired).toBe(true);
  });

  it("is invalid when the signature does not verify", async () => {
    const { entries, entry } = await oneEntry();
    const result = await check({
      id: entry.id,
      entries,
      verifier: fakeVerifier(REPO_IDENTITY, true),
      now: NOW,
    });
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/signature did not verify/);
  });

  it("is invalid when the signing identity changed", async () => {
    const { entries, entry } = await oneEntry();
    const result = await check({
      id: entry.id,
      entries,
      verifier: fakeVerifier("https://github.com/acme/expenses/other@refs/heads/main"),
      now: NOW,
    });
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/identity differs/);
  });

  it("is invalid when the bundle signs a different receipt", async () => {
    const { entries, entry } = await oneEntry();
    const other = makeReceipt({ id: "vr_other" });
    const tampered = entries.map((candidate) =>
      candidate.id === entry.id ? { ...candidate, bundle: makeBundle(other) } : candidate,
    );
    const result = await check({
      id: entry.id,
      entries: tampered,
      verifier: fakeVerifier(REPO_IDENTITY),
      now: NOW,
    });
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/different receipt/);
  });

  it("is invalid when an earlier row was edited", async () => {
    const store = new MemoryEntryStore();
    await append(store, makeReceipt({ id: "vr_A" }), { now: NOW });
    const target = await append(store, makeReceipt({ id: "vr_B" }), { now: NOW });
    const entries = await store.list();
    const tampered = entries.map((candidate) =>
      candidate.seq === 1
        ? { ...candidate, identity: "https://github.com/someone/else/x@refs/heads/main" }
        : candidate,
    );
    const result = await check({
      id: target.id,
      entries: tampered,
      verifier: fakeVerifier(REPO_IDENTITY),
      now: NOW,
    });
    expect(result.status).toBe("invalid");
    expect(result.inclusion.ok).toBe(false);
  });

  it("isn't touched by a break after it, and says when the chain was checked", async () => {
    const store = new MemoryEntryStore();
    const first = await append(store, makeReceipt({ id: "vr_A" }), { now: NOW });
    await append(store, makeReceipt({ id: "vr_B" }), { now: NOW });
    const entries = (await store.list()).map((entry) =>
      entry.seq === 2 ? { ...entry, identity: "somebody else" } : entry,
    );
    const { inclusion } = await check({ id: first.id, entries, now: NOW });
    expect(inclusion).toEqual({
      ok: true,
      head: first.entryHash,
      count: 2,
      checked_at: NOW.toISOString(),
    });
  });

  it("is invalid when its own row no longer matches its hash, whatever the chain said", async () => {
    const { entry } = await oneEntry();
    const result = await verifyLogEntry({
      entry: { ...entry, commit: "changed" },
      chain: { ok: true, head: entry.entryHash, count: 1, checkedAt: NOW.toISOString() },
      now: NOW,
    });
    expect(result.status).toBe("invalid");
    expect(result.inclusion.reason).toContain("does not match the entry's content");
  });
});
