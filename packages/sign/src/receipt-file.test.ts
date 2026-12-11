import { describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core/types";
import { parseReceiptFile } from "./receipt-file.js";
import type { SigstoreBundle } from "./sigstore.js";
import { buildStatement, DSSE_PAYLOAD_TYPE } from "./statement.js";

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

function bundleAround(receipt: Receipt): SigstoreBundle {
  return {
    mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
    verificationMaterial: {},
    dsseEnvelope: {
      payloadType: DSSE_PAYLOAD_TYPE,
      payload: Buffer.from(JSON.stringify(buildStatement(receipt))).toString("base64"),
      signatures: [{ sig: Buffer.from("not a real signature").toString("base64") }],
    },
  } as unknown as SigstoreBundle;
}

describe("parseReceiptFile", () => {
  it("reads an unsigned receipt predicate", () => {
    const file = parseReceiptFile(JSON.stringify(RECEIPT));

    expect(file.receipt).toEqual(RECEIPT);
    expect(file.bundle).toBeUndefined();
  });

  it("reads a receipt out of a Sigstore bundle and keeps the bundle", () => {
    const bundle = bundleAround(RECEIPT);
    const file = parseReceiptFile(JSON.stringify(bundle));

    expect(file.receipt).toEqual(RECEIPT);
    expect(file.bundle).toEqual(bundle);
  });

  it("rejects a bundle whose statement is not a receipt", () => {
    const bundle = bundleAround(RECEIPT) as unknown as {
      dsseEnvelope: { payload: string };
    };
    bundle.dsseEnvelope.payload = Buffer.from(
      JSON.stringify({
        _type: "x",
        subject: [],
        predicateType: "https://example.com",
        predicate: {},
      }),
    ).toString("base64");

    expect(() => parseReceiptFile(JSON.stringify(bundle))).toThrow(/does not contain a receipt/);
  });

  it("rejects JSON that is neither shape", () => {
    expect(() => parseReceiptFile('{"hello":"world"}')).toThrow(/neither a ValidationRoom receipt/);
  });

  it("rejects invalid JSON", () => {
    expect(() => parseReceiptFile("not json")).toThrow(/not valid JSON/);
  });
});
