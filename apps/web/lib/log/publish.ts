import type { Receipt } from "@validationroom/core/types";
import { isSigstoreBundle, parseReceiptFile, type BundleVerifier } from "@validationroom/sign";

import { identityMatchesRepo } from "./identity";
import type { RateLimiter } from "./rate-limit";
import { appendReceipt, DuplicateIdError, type EntryStore } from "./store";

export interface PublishDeps {
  /** Verifies the Sigstore bundle. Tests pass a fake. */
  verifier: BundleVerifier;
  store: EntryStore;
  limiter: RateLimiter;
  /** The caller's address, for the per-IP limit. */
  ip?: string;
  /** For tests. Defaults to now. */
  now?: Date;
}

export type PublishResponse =
  | { status: 200 | 201; body: { id: string; entry_hash: string } }
  | {
      status: 400 | 403 | 409 | 429 | 500;
      body: { error: string; retry_after_s?: number };
    };

function tooMany(retryAfterMs: number): PublishResponse {
  return {
    status: 429,
    body: {
      error: "Too many receipts from this repo or address. Try again later.",
      retry_after_s: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    },
  };
}

/**
 * The logic behind POST /api/log. A receipt is accepted only when its Sigstore
 * signature verifies, the signing identity belongs to the receipt's repo and
 * neither the repo nor the caller is over its rate limit. The signed bundle is
 * stored with the entry so the signature can be checked again later.
 */
export async function handlePublish(body: unknown, deps: PublishDeps): Promise<PublishResponse> {
  const ipLimit = deps.limiter.check(`ip:${deps.ip ?? "unknown"}`);
  if (!ipLimit.allowed) {
    return tooMany(ipLimit.retryAfterMs);
  }

  if (!isSigstoreBundle(body)) {
    return {
      status: 400,
      body: { error: "Send a Sigstore-signed receipt bundle as the JSON body." },
    };
  }

  let receipt: Receipt;
  try {
    receipt = parseReceiptFile(JSON.stringify(body)).receipt;
  } catch {
    return {
      status: 400,
      body: { error: "The bundle does not contain a ValidationRoom receipt." },
    };
  }

  if (receipt.attestation === "local-unsigned") {
    return {
      status: 400,
      body: { error: "A receipt marked local-unsigned cannot be published." },
    };
  }

  let identity: string | undefined;
  try {
    identity = (await deps.verifier.verify(body)).identity;
  } catch (error) {
    const reason = error instanceof Error && error.message.length > 0 ? `: ${error.message}` : "";
    return { status: 403, body: { error: `The receipt's signature did not verify${reason}` } };
  }
  if (identity === undefined) {
    return {
      status: 403,
      body: { error: "The signature has no identity to compare with the receipt's repo." },
    };
  }
  if (!identityMatchesRepo(identity, receipt.subject.repo)) {
    return {
      status: 403,
      body: { error: "The signing identity does not match the receipt's repo." },
    };
  }

  const repoLimit = deps.limiter.check(`repo:${receipt.subject.repo.toLowerCase()}`);
  if (!repoLimit.allowed) {
    return tooMany(repoLimit.retryAfterMs);
  }

  try {
    const { entry, created } = await appendReceipt(deps.store, receipt, {
      bundle: body,
      identity,
      ...(deps.now === undefined ? {} : { now: deps.now }),
    });
    return {
      status: created ? 201 : 200,
      body: { id: entry.id, entry_hash: entry.entryHash },
    };
  } catch (error) {
    if (error instanceof DuplicateIdError) {
      return { status: 409, body: { error: error.message } };
    }
    throw error;
  }
}
