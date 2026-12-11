import { generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createEnvelope,
  envelopeSigningBytes,
  envelopeStatement,
  preAuthenticationEncoding,
  signEnvelope,
  verifyEnvelope,
  type Signer,
  type Verifier,
} from "./dsse.js";
import { buildStatement, DSSE_PAYLOAD_TYPE, type InTotoStatement } from "./statement.js";
import type { Receipt } from "@validationroom/core/types";

const RECEIPT: Receipt = {
  subject: {
    repo: "github.com/acme/expenses",
    commit: "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123",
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
};

const STATEMENT: InTotoStatement = buildStatement(RECEIPT);
const { publicKey, privateKey } = generateKeyPairSync("ed25519");

const SIGNER: Signer = {
  keyid: "test-key",
  async sign(payload) {
    return sign(null, Buffer.from(payload), privateKey);
  },
};

const VERIFIER: Verifier = {
  async verify(payload, signature) {
    return verify(null, Buffer.from(payload), publicKey, Buffer.from(signature));
  },
};

describe("preAuthenticationEncoding", () => {
  it("matches the DSSE format exactly", () => {
    expect(preAuthenticationEncoding("a/b", Buffer.from("hi")).toString("utf-8")).toBe(
      "DSSEv1 3 a/b 2 hi",
    );
  });

  it("counts bytes, not characters", () => {
    const encoded = preAuthenticationEncoding("a", Buffer.from("é"));
    expect(encoded.toString("utf-8")).toBe("DSSEv1 1 a 2 é");
  });
});

describe("envelope", () => {
  it("carries the statement as base64 with the in-toto payload type", () => {
    const envelope = createEnvelope(STATEMENT);

    expect(envelope.payloadType).toBe(DSSE_PAYLOAD_TYPE);
    expect(JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf-8"))).toEqual(
      STATEMENT,
    );
    expect(envelope.signatures).toEqual([]);
    expect(envelopeStatement(envelope)).toEqual(STATEMENT);
  });

  it("rejects another payload type", () => {
    const envelope = { ...createEnvelope(STATEMENT), payloadType: "application/json" };
    expect(() => envelopeStatement(envelope)).toThrow(/Unsupported DSSE payload type/);
  });
});

describe("signEnvelope and verifyEnvelope", () => {
  it("verifies a signature over the PAE bytes", async () => {
    const envelope = await signEnvelope(STATEMENT, SIGNER);

    expect(envelope.signatures).toHaveLength(1);
    expect(envelope.signatures[0]?.keyid).toBe("test-key");
    expect(await verifyEnvelope(envelope, VERIFIER)).toEqual([true]);
  });

  it("fails when the payload is tampered with", async () => {
    const envelope = await signEnvelope(STATEMENT, SIGNER);
    const tampered = {
      ...envelope,
      payload: Buffer.from(
        JSON.stringify({ ...STATEMENT, predicate: { ...RECEIPT, results: [] } }),
      ).toString("base64"),
    };

    expect(await verifyEnvelope(tampered, VERIFIER)).toEqual([false]);
  });

  it("fails when the payload type is changed", async () => {
    const envelope = await signEnvelope(STATEMENT, SIGNER);
    const tampered = { ...envelope, payloadType: "application/json" };

    expect(await verifyEnvelope(tampered, VERIFIER)).toEqual([false]);
  });

  it("fails with another key", async () => {
    const envelope = await signEnvelope(STATEMENT, SIGNER);
    const other = generateKeyPairSync("ed25519");
    const otherVerifier: Verifier = {
      async verify(payload, signature) {
        return verify(null, Buffer.from(payload), other.publicKey, Buffer.from(signature));
      },
    };

    expect(await verifyEnvelope(envelope, otherVerifier)).toEqual([false]);
  });

  it("signs the PAE bytes, not the bare payload", async () => {
    const envelope = await signEnvelope(STATEMENT, SIGNER);
    const signature = Buffer.from(envelope.signatures[0]?.sig ?? "", "base64");
    const payload = Buffer.from(envelope.payload, "base64");

    expect(verify(null, payload, publicKey, signature)).toBe(false);
    expect(verify(null, envelopeSigningBytes(envelope), publicKey, signature)).toBe(true);
  });
});
