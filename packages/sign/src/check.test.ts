import { describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core/types";
import { checkReceipt } from "./check.js";
import type { BundleVerifier, SigstoreBundle } from "./sigstore.js";

const COMMIT = "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123";

function receipt(overrides: Partial<Receipt> = {}): Receipt {
  return {
    subject: {
      repo: "github.com/acme/expenses",
      commit: COMMIT,
      schema_hash: `sha256:${"a".repeat(64)}`,
      contract_hash: `sha256:${"b".repeat(64)}`,
      target: "local",
    },
    run: { id: "vr_test", at: "2026-12-10T19:00:00.000Z", runner: "local", duration_s: 1 },
    independence: {
      builder_vendor: "unknown",
      builder_vendor_source: "unknown",
      models: [],
      cross_vendor: false,
    },
    plugins: [],
    results: [{ rule: "r", outcome: "not_reproduced" }],
    summary: { proven_fail: 0, not_reproduced: 1, advisory: 0, not_tested: 0, not_applicable: 0 },
    valid_while: "subject.commit, schema_hash and contract_hash are unchanged",
    expires_at: "2027-01-09T19:00:00.000Z",
    spec_version: "0.1",
    attestation: "local-unsigned",
    ...overrides,
  };
}

const BUNDLE = {
  mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
  verificationMaterial: {},
  dsseEnvelope: { payload: "", payloadType: "application/vnd.in-toto+json", signatures: [] },
} as unknown as SigstoreBundle;

const VERIFIER: BundleVerifier = {
  async verify() {
    return {
      identity: "https://github.com/acme/expenses/.github/workflows/ci.yml@refs/heads/main",
    };
  },
};

const FAILING_VERIFIER: BundleVerifier = {
  async verify() {
    throw new Error("certificate has expired");
  },
};

const NOW = new Date("2026-12-11T00:00:00.000Z");

describe("checkReceipt", () => {
  it("passes a fresh unsigned receipt and says the signature was not checked", async () => {
    const result = await checkReceipt({ receipt: receipt(), commit: COMMIT, now: NOW });

    expect(result.status).toBe("valid");
    expect(result.signed).toBe(false);
    expect(result.problems).toEqual([]);
    expect(result.notes.join(" ")).toMatch(/unsigned/);
  });

  it("passes a fresh signed receipt and records the identity", async () => {
    const result = await checkReceipt({
      receipt: receipt({ attestation: "sigstore" }),
      bundle: BUNDLE,
      verifier: VERIFIER,
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("valid");
    expect(result.signed).toBe(true);
    expect(result.identity).toContain("github.com/acme/expenses");
  });

  it("is stale after a new commit", async () => {
    const result = await checkReceipt({
      receipt: receipt(),
      commit: "1234567890abcdef1234567890abcdef12345678",
      now: NOW,
    });

    expect(result.status).toBe("stale");
    expect(result.problems.join(" ")).toMatch(/current commit is 1234567/);
  });

  it("accepts a short commit that matches the receipt", async () => {
    const result = await checkReceipt({
      receipt: receipt({ subject: { ...receipt().subject, commit: COMMIT.slice(0, 8) } }),
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("valid");
  });

  it("is expired after 30 days", async () => {
    const result = await checkReceipt({
      receipt: receipt(),
      commit: COMMIT,
      now: new Date("2027-01-10T00:00:00.000Z"),
    });

    expect(result.status).toBe("expired");
    expect(result.problems.join(" ")).toMatch(/expired at 2027-01-09/);
  });

  it("is expired at the exact expiry time", async () => {
    const result = await checkReceipt({
      receipt: receipt(),
      commit: COMMIT,
      now: new Date("2027-01-09T19:00:00.000Z"),
    });

    expect(result.status).toBe("expired");
  });

  it("is invalid when the signature does not verify", async () => {
    const result = await checkReceipt({
      receipt: receipt({ attestation: "sigstore" }),
      bundle: BUNDLE,
      verifier: FAILING_VERIFIER,
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/certificate has expired/);
  });

  it("is invalid when a signed receipt has no bundle", async () => {
    const result = await checkReceipt({
      receipt: receipt({ attestation: "sigstore" }),
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/no signature bundle/);
  });

  it("is invalid when a bundle has no verifier", async () => {
    const result = await checkReceipt({
      receipt: receipt({ attestation: "sigstore" }),
      bundle: BUNDLE,
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/no signature verifier/);
  });

  it("is invalid when the expiry is not a date", async () => {
    const result = await checkReceipt({
      receipt: receipt({ expires_at: "soon" }),
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toMatch(/not a date/);
  });

  it("notes that staleness was not checked when the commit is unknown", async () => {
    const result = await checkReceipt({ receipt: receipt(), now: NOW });

    expect(result.status).toBe("valid");
    expect(result.notes.join(" ")).toMatch(/commit is unknown/);
  });

  it("notes that staleness was not checked when the receipt has no commit", async () => {
    const result = await checkReceipt({
      receipt: receipt({ subject: { ...receipt().subject, commit: "unknown" } }),
      commit: COMMIT,
      now: NOW,
    });

    expect(result.status).toBe("valid");
    expect(result.notes.join(" ")).toMatch(/does not name a commit/);
  });
});
