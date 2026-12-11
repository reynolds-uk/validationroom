import { createHash } from "node:crypto";
import type { Receipt } from "@validationroom/core/types";

/** The in-toto statement type used for every receipt. */
export const INTOTO_STATEMENT_TYPE = "https://in-toto.io/Statement/v1";
/** The DSSE payload type for an in-toto statement. */
export const DSSE_PAYLOAD_TYPE = "application/vnd.in-toto+json";
/** The predicate type of a ValidationRoom receipt. */
export const RECEIPT_PREDICATE_TYPE = "https://validationroom.com/spec/receipt/v0.1";

export interface InTotoSubject {
  name: string;
  digest: Record<string, string>;
}

export interface InTotoStatement {
  _type: typeof INTOTO_STATEMENT_TYPE;
  subject: InTotoSubject[];
  predicateType: typeof RECEIPT_PREDICATE_TYPE;
  predicate: Receipt;
}

/**
 * JSON with object keys sorted, so a digest never depends on key order.
 * Arrays keep their order.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Wraps a receipt in an in-toto statement. The subject names the app at the
 * commit and its digest binds the receipt's subject block (repo, commit,
 * schema hash, contract hash and target). It is a binding digest, not a hash
 * of the source tree.
 */
export function buildStatement(receipt: Receipt): InTotoStatement {
  return {
    _type: INTOTO_STATEMENT_TYPE,
    subject: [
      {
        name: `${receipt.subject.repo}@${receipt.subject.commit}`,
        digest: { sha256: sha256Hex(canonicalJson(receipt.subject)) },
      },
    ],
    predicateType: RECEIPT_PREDICATE_TYPE,
    predicate: receipt,
  };
}

export function statementBytes(statement: InTotoStatement): Buffer {
  return Buffer.from(JSON.stringify(statement), "utf-8");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses an in-toto statement and checks it carries a receipt predicate. */
export function readStatement(source: string | Uint8Array): InTotoStatement {
  const text = typeof source === "string" ? source : Buffer.from(source).toString("utf-8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The statement is not valid JSON.");
  }

  if (
    !isRecord(value) ||
    value["_type"] !== INTOTO_STATEMENT_TYPE ||
    value["predicateType"] !== RECEIPT_PREDICATE_TYPE ||
    !isRecord(value["predicate"]) ||
    !Array.isArray(value["subject"])
  ) {
    throw new Error("The statement is not a ValidationRoom receipt statement.");
  }

  return value as unknown as InTotoStatement;
}
