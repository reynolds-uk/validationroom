import type { Receipt } from "@validationroom/core/types";
import type { BundleVerifier, SigstoreBundle } from "./sigstore.js";

export type CheckStatus = "valid" | "stale" | "expired" | "invalid";

export interface CheckInput {
  receipt: Receipt;
  /** The signature bundle, when the receipt is signed. */
  bundle?: SigstoreBundle;
  /** Verifies the bundle. Without one a signed receipt cannot be checked. */
  verifier?: BundleVerifier;
  /** The current commit. When omitted, staleness is not checked. */
  commit?: string;
  /** For tests. Defaults to now. */
  now?: Date;
}

export interface CheckResult {
  status: CheckStatus;
  /** True when a bundle was present and its signature verified. */
  signed: boolean;
  /** True when the file carried a signature bundle at all. */
  hasBundle: boolean;
  identity?: string;
  /** Reasons the receipt is invalid, expired or stale. */
  problems: string[];
  /** Checks that could not run, or that passed with a caveat. */
  notes: string[];
}

/** Short shas are accepted, but only down to seven characters. */
const MIN_COMMIT_LENGTH = 7;

function sameCommit(left: string, right: string): boolean {
  if (left === right) {
    return true;
  }
  const shared = Math.min(left.length, right.length);
  return shared >= MIN_COMMIT_LENGTH && (left.startsWith(right) || right.startsWith(left));
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checks a receipt against its signature, its expiry and the current commit.
 * The signature is only checked when a bundle and a verifier are both given;
 * a local unsigned receipt is reported as such rather than failed.
 */
export async function checkReceipt(input: CheckInput): Promise<CheckResult> {
  const { receipt } = input;
  const now = input.now ?? new Date();
  const problems: string[] = [];
  const notes: string[] = [];
  let invalid = false;
  let expired = false;
  let stale = false;
  let signed = false;
  let identity: string | undefined;

  if (input.bundle !== undefined) {
    if (input.verifier === undefined) {
      problems.push("the receipt is signed but no signature verifier is available");
      invalid = true;
    } else {
      try {
        const verified = await input.verifier.verify(input.bundle);
        signed = true;
        identity = verified.identity;
      } catch (error) {
        problems.push(`the signature did not verify: ${message(error)}`);
        invalid = true;
      }
    }
  } else if (receipt.attestation === "sigstore") {
    problems.push(
      "the receipt says it was signed with Sigstore, but no signature bundle was provided",
    );
    invalid = true;
  } else {
    notes.push("unsigned: this is a local receipt, so there is no signature to check");
  }

  const expires = new Date(receipt.expires_at);
  if (Number.isNaN(expires.getTime())) {
    problems.push(`the expiry "${receipt.expires_at}" is not a date`);
    invalid = true;
  } else if (now.getTime() >= expires.getTime()) {
    problems.push(`the receipt expired at ${expires.toISOString()}`);
    expired = true;
  }

  if (input.commit === undefined) {
    notes.push("the current commit is unknown, so staleness was not checked");
  } else if (receipt.subject.commit === "unknown") {
    notes.push("the receipt does not name a commit, so staleness was not checked");
  } else if (!sameCommit(receipt.subject.commit, input.commit)) {
    problems.push(
      `the receipt is for commit ${receipt.subject.commit}, but the current commit is ${input.commit}`,
    );
    stale = true;
  }

  const status: CheckStatus = invalid ? "invalid" : expired ? "expired" : stale ? "stale" : "valid";

  return {
    status,
    signed,
    hasBundle: input.bundle !== undefined,
    ...(identity === undefined ? {} : { identity }),
    problems,
    notes,
  };
}
