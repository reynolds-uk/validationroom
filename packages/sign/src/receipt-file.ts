import type { Receipt } from "@validationroom/core/types";
import { isSigstoreBundle, type SigstoreBundle } from "./sigstore.js";
import { readStatement } from "./statement.js";

export interface ReceiptFile {
  receipt: Receipt;
  /** Present when the file is a Sigstore bundle. */
  bundle?: SigstoreBundle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A light shape check for a receipt predicate. The schema check is in spec/. */
export function isReceipt(value: unknown): value is Receipt {
  if (!isRecord(value)) {
    return false;
  }
  const subject = value["subject"];
  return (
    isRecord(subject) &&
    typeof subject["repo"] === "string" &&
    typeof subject["commit"] === "string" &&
    typeof value["expires_at"] === "string" &&
    typeof value["spec_version"] === "string" &&
    Array.isArray(value["results"])
  );
}

/**
 * Reads a receipt predicate or a Sigstore bundle around one. A bundle keeps
 * its signature so `check` can verify it.
 */
export function parseReceiptFile(source: string): ReceiptFile {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("The receipt file is not valid JSON.");
  }

  if (isSigstoreBundle(value)) {
    let statement;
    try {
      statement = readStatement(Buffer.from(value.dsseEnvelope.payload, "base64"));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`The Sigstore bundle does not contain a receipt statement: ${reason}`);
    }
    return { receipt: statement.predicate, bundle: value };
  }

  if (isReceipt(value)) {
    return { receipt: value };
  }

  throw new Error("The file is neither a ValidationRoom receipt nor a Sigstore bundle around one.");
}
