import type { Receipt } from "@validationroom/core/types";
import {
  canonicalJson,
  parseReceiptFile,
  type BundleVerifier,
  type SigstoreBundle,
} from "@validationroom/sign";

import { computeEntryHash, type LogEntry } from "./chain";
import type { ChainState, NewestReceipt } from "./reader";

export type LogVerifyStatus = "valid" | "stale" | "expired" | "invalid";

export interface LogVerifyResult {
  id: string;
  status: LogVerifyStatus;
  /** Included so `validationroom check <id>` can read it from the API. */
  receipt: Receipt;
  bundle: SigstoreBundle;
  /** `checked_at` is when the oldest part of the log this relies on was last read in full. */
  inclusion: { ok: boolean; head: string; count: number; checked_at: string; reason?: string };
  signature: { ok: boolean; identity?: string; reason?: string };
  expiry: { expires_at: string; expired: boolean };
  /** True when a newer receipt for the same repo is at another commit. */
  stale: boolean;
  problems: string[];
  notes: string[];
}

export interface VerifyLogEntryInput {
  entry: LogEntry;
  /** The last check of the whole chain. */
  chain: ChainState;
  /** The newest entry for the same repo, which may be this one. */
  newest?: NewestReceipt;
  /** Re-checks the Sigstore signature. Without one the signature is not checked. */
  verifier?: BundleVerifier;
  /** For tests. Defaults to now. */
  now?: Date;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checks one receipt in the log: that its row still matches its own hash and is
 * part of an unbroken chain, that its stored signature still verifies and belongs to the recorded
 * identity, that it has not expired, and whether a newer receipt for the same
 * repo has superseded it.
 */
export async function verifyLogEntry(
  input: VerifyLogEntryInput,
): Promise<LogVerifyResult> {
  const { entry, chain, newest } = input;
  const now = input.now ?? new Date();
  const problems: string[] = [];
  const notes: string[] = [];
  // An expired or stale receipt is not invalid; only a failed check is.
  let invalid = false;

  // Inclusion: the chain up to and including this entry must add up. A break
  // after it says nothing about it.
  const broken =
    chain.brokenAt !== undefined && chain.brokenAt.seq <= entry.seq
      ? chain.brokenAt
      : computeEntryHash(entry) === entry.entryHash
        ? undefined
        : { id: entry.id, reason: "the entry hash does not match the entry's content" };
  const inclusion = {
    ok: broken === undefined,
    head: broken === undefined ? entry.entryHash : chain.head,
    count: chain.count,
    checked_at: chain.checkedAt,
    ...(broken === undefined ? {} : { reason: `${broken.id}: ${broken.reason}` }),
  };
  if (!inclusion.ok) {
    invalid = true;
    problems.push(`the log chain does not verify: ${inclusion.reason ?? "unknown break"}`);
  }

  // Signature: the stored bundle must sign the stored receipt, as the recorded identity.
  let signatureOk = false;
  let verifiedIdentity: string | undefined;
  if (input.verifier === undefined) {
    notes.push("no signature verifier was available, so the signature was not re-checked");
  } else {
    let bundleReceipt: Receipt | undefined;
    try {
      bundleReceipt = parseReceiptFile(JSON.stringify(entry.bundle)).receipt;
    } catch (error) {
      invalid = true;
      problems.push(`the stored bundle is unreadable: ${message(error)}`);
    }
    if (
      bundleReceipt !== undefined &&
      canonicalJson(bundleReceipt) !== canonicalJson(entry.receipt)
    ) {
      invalid = true;
      problems.push("the stored bundle signs a different receipt from the stored one");
    } else if (bundleReceipt !== undefined) {
      try {
        verifiedIdentity = (await input.verifier.verify(entry.bundle)).identity;
        if (verifiedIdentity === undefined) {
          invalid = true;
          problems.push("the signature has no identity");
        } else if (verifiedIdentity.toLowerCase() !== entry.identity.toLowerCase()) {
          invalid = true;
          problems.push("the signing identity differs from the one recorded when it was published");
        } else {
          signatureOk = true;
        }
      } catch (error) {
        invalid = true;
        problems.push(`the signature did not verify: ${message(error)}`);
      }
    }
  }

  // Expiry.
  const expires = new Date(entry.receipt.expires_at);
  const badExpiry = Number.isNaN(expires.getTime());
  const expired = badExpiry ? true : now.getTime() >= expires.getTime();
  if (badExpiry) {
    invalid = true;
    problems.push(`the expiry "${entry.receipt.expires_at}" is not a date`);
  } else if (expired) {
    notes.push(`the receipt expired at ${expires.toISOString()}`);
  }

  // Staleness: a later receipt for the same repo at a different commit.
  let stale = false;
  if (newest !== undefined && newest.seq > entry.seq && newest.commit !== entry.commit) {
    stale = true;
    notes.push(`a newer receipt for this repo is for commit ${newest.commit}`);
  }

  const status: LogVerifyStatus = invalid
    ? "invalid"
    : expired
      ? "expired"
      : stale
        ? "stale"
        : "valid";

  return {
    id: entry.id,
    status,
    receipt: entry.receipt,
    bundle: entry.bundle,
    inclusion,
    signature: {
      ok: signatureOk,
      ...(verifiedIdentity === undefined ? {} : { identity: verifiedIdentity }),
    },
    expiry: { expires_at: entry.receipt.expires_at, expired },
    stale,
    problems,
    notes,
  };
}
