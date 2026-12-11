import { readFileSync } from "node:fs";
import {
  isSigstoreBundle,
  parseReceiptFile,
  type CheckResult,
  type ReceiptFile,
} from "@validationroom/sign";
import type { Receipt } from "@validationroom/core/types";

export interface CheckCommandOptions {
  /** A receipt file, or a receipt id to look up in the log. */
  target: string;
  logUrl: string;
  fetchImpl?: typeof fetch;
}

export interface CheckCommandResult {
  receipt: Receipt;
  result: CheckResult;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

/** Ids are `vr_` followed by the ULID the run made. */
export function looksLikeReceiptId(target: string): boolean {
  return /^vr_[A-Za-z0-9]+$/.test(target);
}

/**
 * Reads a receipt from the log. The API returns the receipt, optionally with
 * the Sigstore bundle that signed it.
 */
export async function fetchReceipt(
  id: string,
  logUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReceiptFile> {
  const url = `${trimSlash(logUrl)}/api/verify?id=${encodeURIComponent(id)}`;
  const response = await fetchImpl(url, { headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`The log answered HTTP ${response.status} for ${id}.`);
  }

  const body: unknown = await response.json();
  if (isRecord(body) && isRecord(body["receipt"])) {
    const file = parseReceiptFile(JSON.stringify(body["receipt"]));
    if (isSigstoreBundle(body["bundle"])) {
      return { receipt: file.receipt, bundle: body["bundle"] };
    }
    return file;
  }

  return parseReceiptFile(JSON.stringify(body));
}

export async function readReceiptTarget(options: CheckCommandOptions): Promise<ReceiptFile> {
  if (looksLikeReceiptId(options.target)) {
    return fetchReceipt(options.target, options.logUrl, options.fetchImpl);
  }
  return parseReceiptFile(readFileSync(options.target, "utf-8"));
}

/** The lines the CLI prints for a check. */
export function formatCheckOutcome(outcome: CheckCommandResult): string[] {
  const { receipt, result } = outcome;
  const lines = [
    `Receipt: ${receipt.subject.repo}@${receipt.subject.commit} (target ${receipt.subject.target})`,
    result.signed
      ? `Signature: sigstore${result.identity === undefined ? "" : ` (${result.identity})`}`
      : result.hasBundle
        ? "Signature: sigstore (did not verify)"
        : "Signature: none",
    `Expiry: ${receipt.expires_at}`,
    `Result: ${result.status}`,
  ];
  for (const problem of result.problems) {
    lines.push(`Problem: ${problem}`);
  }
  for (const note of result.notes) {
    lines.push(`Note: ${note}`);
  }
  return lines;
}
