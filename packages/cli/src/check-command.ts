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

/** The hash-chain inclusion result that GET /api/verify returns for an id. */
export interface LogInclusion {
  ok: boolean;
  head: string;
  count: number;
  reason?: string;
}

export interface ReceiptTarget extends ReceiptFile {
  /** Present when the receipt was fetched from the log rather than a file. */
  inclusion?: LogInclusion;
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
): Promise<ReceiptTarget> {
  const url = `${trimSlash(logUrl)}/api/verify?id=${encodeURIComponent(id)}`;
  const response = await fetchImpl(url, { headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`The log answered HTTP ${response.status} for ${id}.`);
  }

  const body: unknown = await response.json();
  if (isRecord(body) && isRecord(body["receipt"])) {
    const file = parseReceiptFile(JSON.stringify(body["receipt"]));
    const bundle = isSigstoreBundle(body["bundle"]) ? body["bundle"] : undefined;
    const inclusion = readInclusion(body["inclusion"]);
    return {
      receipt: file.receipt,
      ...(bundle === undefined ? {} : { bundle }),
      ...(inclusion === undefined ? {} : { inclusion }),
    };
  }

  return parseReceiptFile(JSON.stringify(body));
}

function readInclusion(value: unknown): LogInclusion | undefined {
  if (
    !isRecord(value) ||
    typeof value["ok"] !== "boolean" ||
    typeof value["head"] !== "string" ||
    typeof value["count"] !== "number"
  ) {
    return undefined;
  }
  return {
    ok: value["ok"],
    head: value["head"],
    count: value["count"],
    ...(typeof value["reason"] === "string" ? { reason: value["reason"] } : {}),
  };
}

export async function readReceiptTarget(options: CheckCommandOptions): Promise<ReceiptTarget> {
  if (looksLikeReceiptId(options.target)) {
    return fetchReceipt(options.target, options.logUrl, options.fetchImpl);
  }
  return parseReceiptFile(readFileSync(options.target, "utf-8"));
}

/**
 * True when the check passed: the receipt is valid and, when it came from the
 * log, its hash-chain inclusion also verified.
 */
export function checkPassed(result: CheckResult, inclusion?: LogInclusion): boolean {
  return result.status === "valid" && (inclusion === undefined || inclusion.ok);
}

/** The lines the CLI prints for a check. */
export function formatCheckOutcome(
  outcome: CheckCommandResult & { inclusion?: LogInclusion },
): string[] {
  const { receipt, result, inclusion } = outcome;
  const lines = [
    `Receipt: ${receipt.subject.repo}@${receipt.subject.commit} (target ${receipt.subject.target})`,
    result.signed
      ? `Signature: sigstore${result.identity === undefined ? "" : ` (${result.identity})`}`
      : result.hasBundle
        ? "Signature: sigstore (did not verify)"
        : "Signature: none",
    ...(inclusion === undefined
      ? []
      : [
          inclusion.ok
            ? `Inclusion: in the log chain (${inclusion.count} entries, head ${inclusion.head})`
            : "Inclusion: not in the log chain",
        ]),
    `Expiry: ${receipt.expires_at}`,
    `Result: ${result.status}`,
  ];
  for (const problem of result.problems) {
    lines.push(`Problem: ${problem}`);
  }
  if (inclusion !== undefined && !inclusion.ok) {
    lines.push(
      `Problem: the log chain does not include this receipt${inclusion.reason === undefined ? "" : `: ${inclusion.reason}`}`,
    );
  }
  for (const note of result.notes) {
    lines.push(`Note: ${note}`);
  }
  return lines;
}
