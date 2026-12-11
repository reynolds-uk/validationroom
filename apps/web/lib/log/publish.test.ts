import { describe, expect, it } from "vitest";

import { identityMatchesRepo, normaliseRepo } from "./identity";
import { createRateLimiter } from "./rate-limit";
import { handlePublish } from "./publish";
import { MemoryEntryStore } from "./store";
import { fakeVerifier, makeBundle, makeReceipt, REPO_IDENTITY } from "./test-support";

const NOW = new Date("2026-12-11T10:00:00Z");

function publish(
  body: unknown,
  options: {
    store?: MemoryEntryStore;
    /** null means the verifier returns no identity. */
    identity?: string | null;
    fail?: boolean;
    limit?: number;
    ip?: string;
  } = {},
) {
  const store = options.store ?? new MemoryEntryStore();
  const limiter = createRateLimiter({
    limit: options.limit ?? 30,
    windowMs: 60_000,
    now: () => NOW.getTime(),
  });
  return {
    store,
    run: () =>
      handlePublish(body, {
        verifier: fakeVerifier(
          options.identity === undefined ? REPO_IDENTITY : (options.identity ?? undefined),
          options.fail ?? false,
        ),
        store,
        limiter,
        ip: options.ip ?? "198.51.100.1",
        now: NOW,
      }),
  };
}

describe("identityMatchesRepo", () => {
  it("normalises a repo", () => {
    expect(normaliseRepo("https://GitHub.com/Acme/Expenses.git/")).toBe("github.com/acme/expenses");
  });

  it("accepts a workflow identity under the repo", () => {
    expect(identityMatchesRepo(REPO_IDENTITY, "github.com/acme/expenses")).toBe(true);
    expect(identityMatchesRepo(REPO_IDENTITY, "https://github.com/acme/expenses")).toBe(true);
    expect(identityMatchesRepo(REPO_IDENTITY.toUpperCase(), "GitHub.com/acme/EXPENSES")).toBe(true);
  });

  it("rejects a look-alike repo, another repo, an email and nothing", () => {
    expect(identityMatchesRepo(REPO_IDENTITY, "github.com/acme/expenses-evil")).toBe(false);
    expect(identityMatchesRepo(REPO_IDENTITY, "github.com/other/expenses")).toBe(false);
    expect(identityMatchesRepo("dev@acme.example", "github.com/acme/expenses")).toBe(false);
    expect(identityMatchesRepo(undefined, "github.com/acme/expenses")).toBe(false);
    expect(identityMatchesRepo(REPO_IDENTITY, "")).toBe(false);
  });
});

describe("handlePublish", () => {
  it("accepts a signed bundle and stores the entry", async () => {
    const receipt = makeReceipt();
    const { run, store } = publish(makeBundle(receipt));
    const result = await run();
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ id: receipt.run.id });
    const [entry] = await store.list();
    expect(entry?.identity).toBe(REPO_IDENTITY);
    expect(entry?.commit).toBe(receipt.subject.commit);
  });

  it("rejects a plain receipt with no signature", async () => {
    const { run } = publish(makeReceipt());
    const result = await run();
    expect(result.status).toBe(400);
  });

  it("rejects a body that is not JSON", async () => {
    const { run } = publish(undefined);
    expect((await run()).status).toBe(400);
  });

  it("rejects a receipt marked local-unsigned", async () => {
    const receipt = makeReceipt({ attestation: "local-unsigned" });
    const { run } = publish(makeBundle(receipt));
    const result = await run();
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ error: expect.stringMatching(/local-unsigned/) });
  });

  it("rejects a forged signature", async () => {
    const { run } = publish(makeBundle(makeReceipt()), { fail: true });
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ error: expect.stringMatching(/did not verify/) });
  });

  it("rejects a signature with no identity", async () => {
    const { run } = publish(makeBundle(makeReceipt()), { identity: null });
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ error: expect.stringMatching(/no identity/) });
  });

  it("rejects an identity that does not match the repo", async () => {
    const { run } = publish(makeBundle(makeReceipt()), {
      identity: "https://github.com/someone/else/.github/workflows/verify.yml@refs/heads/main",
    });
    const result = await run();
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ error: expect.stringMatching(/does not match/) });
  });

  it("returns the existing entry for an identical republish", async () => {
    const store = new MemoryEntryStore();
    const body = makeBundle(makeReceipt());
    const first = await publish(body, { store }).run();
    const second = await publish(body, { store }).run();
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await store.list()).toHaveLength(1);
  });

  it("returns 409 for the same id with different content", async () => {
    const store = new MemoryEntryStore();
    await publish(makeBundle(makeReceipt({ id: "vr_A" })), { store }).run();
    const result = await publish(makeBundle(makeReceipt({ id: "vr_A", commit: "other" })), {
      store,
    }).run();
    expect(result.status).toBe(409);
  });

  it("limits per repo even from a new address", async () => {
    const store = new MemoryEntryStore();
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => NOW.getTime() });
    const deps = (ip: string) => ({
      verifier: fakeVerifier(REPO_IDENTITY),
      store,
      limiter,
      ip,
      now: NOW,
    });
    expect(
      (await handlePublish(makeBundle(makeReceipt({ id: "vr_A" })), deps("198.51.100.1"))).status,
    ).toBe(201);
    const second = await handlePublish(
      makeBundle(makeReceipt({ id: "vr_B" })),
      deps("198.51.100.2"),
    );
    expect(second.status).toBe(429);
    expect(second.body).toMatchObject({ retry_after_s: expect.any(Number) });
  });

  it("limits per address even for a new repo", async () => {
    const store = new MemoryEntryStore();
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: () => NOW.getTime() });
    const deps = () => ({
      verifier: fakeVerifier(REPO_IDENTITY),
      store,
      limiter,
      ip: "198.51.100.1",
      now: NOW,
    });
    await handlePublish(makeBundle(makeReceipt({ id: "vr_A" })), deps());
    const second = await handlePublish(makeBundle(makeReceipt({ id: "vr_B" })), deps());
    expect(second.status).toBe(429);
  });
});

describe("createRateLimiter", () => {
  it("allows up to the limit and resets after the window", () => {
    let at = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => at });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(true);
    const blocked = limiter.check("a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(1000);
    expect(limiter.check("b").allowed).toBe(true);
    at = 1000;
    expect(limiter.check("a").allowed).toBe(true);
  });
});
