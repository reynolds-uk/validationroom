import { describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core/types";
import {
  buildStatement,
  canonicalJson,
  INTOTO_STATEMENT_TYPE,
  readStatement,
  RECEIPT_PREDICATE_TYPE,
  sha256Hex,
  statementBytes,
} from "./statement.js";

const RECEIPT: Receipt = {
  subject: {
    repo: "github.com/acme/expenses",
    commit: "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123",
    schema_hash: `sha256:${"a".repeat(64)}`,
    contract_hash: `sha256:${"b".repeat(64)}`,
    target: "local",
  },
  run: {
    id: "vr_01JEG9ZK4T7Q2W8N5X3B6C0D1E",
    at: "2026-12-10T19:00:00.000Z",
    runner: "local",
    duration_s: 12,
  },
  independence: {
    builder_vendor: "anthropic",
    builder_vendor_source: "contract",
    models: [],
    cross_vendor: false,
  },
  plugins: [],
  results: [{ rule: "expenses-owner-only", outcome: "not_reproduced" }],
  summary: { proven_fail: 0, not_reproduced: 1, advisory: 0, not_tested: 0, not_applicable: 0 },
  valid_while: "subject.commit, schema_hash and contract_hash are unchanged",
  expires_at: "2027-01-09T19:00:00.000Z",
  spec_version: "0.1",
  attestation: "local-unsigned",
};

describe("canonicalJson", () => {
  it("sorts object keys but keeps array order", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
  });

  it("drops undefined values", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });
});

describe("buildStatement", () => {
  it("names the app at the commit and binds the receipt subject", () => {
    const statement = buildStatement(RECEIPT);

    expect(statement._type).toBe(INTOTO_STATEMENT_TYPE);
    expect(statement.predicateType).toBe(RECEIPT_PREDICATE_TYPE);
    expect(statement.predicate).toEqual(RECEIPT);
    expect(statement.subject).toHaveLength(1);
    expect(statement.subject[0]?.name).toBe(`github.com/acme/expenses@${RECEIPT.subject.commit}`);
    expect(statement.subject[0]?.digest["sha256"]).toBe(sha256Hex(canonicalJson(RECEIPT.subject)));
  });

  it("does not depend on key order", () => {
    const reordered = {
      ...RECEIPT,
      subject: {
        target: RECEIPT.subject.target,
        contract_hash: RECEIPT.subject.contract_hash,
        schema_hash: RECEIPT.subject.schema_hash,
        commit: RECEIPT.subject.commit,
        repo: RECEIPT.subject.repo,
      },
    } as Receipt;

    expect(buildStatement(reordered).subject).toEqual(buildStatement(RECEIPT).subject);
  });
});

describe("readStatement", () => {
  it("round-trips a statement from bytes", () => {
    const parsed = readStatement(statementBytes(buildStatement(RECEIPT)));
    expect(parsed.predicate).toEqual(RECEIPT);
  });

  it("rejects a statement with another predicate type", () => {
    const value = JSON.parse(statementBytes(buildStatement(RECEIPT)).toString("utf-8"));
    value.predicateType = "https://example.com/other";

    expect(() => readStatement(JSON.stringify(value))).toThrow(/not a ValidationRoom receipt/);
  });

  it("rejects invalid JSON", () => {
    expect(() => readStatement("{")).toThrow(/not valid JSON/);
  });
});
