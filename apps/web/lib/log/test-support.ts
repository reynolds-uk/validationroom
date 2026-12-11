import type { Receipt } from "@validationroom/core/types";
import {
  buildStatement,
  DSSE_PAYLOAD_TYPE,
  statementBytes,
  type BundleVerifier,
  type SigstoreBundle,
} from "@validationroom/sign";

import { sampleReceipt } from "../sample-receipt";
import { appendReceipt, type EntryStore } from "./store";
import type { LogEntry } from "./chain";

/** An identity that belongs to the sample receipt's repo. */
export const REPO_IDENTITY =
  "https://github.com/acme/expenses/.github/workflows/verify.yml@refs/heads/main";

export interface ReceiptOptions {
  id?: string;
  repo?: string;
  commit?: string;
  results?: Receipt["results"];
  expiresAt?: string;
  attestation?: Receipt["attestation"];
}

export function makeReceipt(options: ReceiptOptions = {}): Receipt {
  return {
    ...sampleReceipt,
    subject: {
      ...sampleReceipt.subject,
      ...(options.repo === undefined ? {} : { repo: options.repo }),
      ...(options.commit === undefined ? {} : { commit: options.commit }),
    },
    run: {
      ...sampleReceipt.run,
      ...(options.id === undefined ? {} : { id: options.id }),
    },
    ...(options.results === undefined ? {} : { results: options.results }),
    ...(options.expiresAt === undefined ? {} : { expires_at: options.expiresAt }),
    ...(options.attestation === undefined ? {} : { attestation: options.attestation }),
  };
}

/** A bundle-shaped object around a receipt, without a real signature. */
export function makeBundle(receipt: Receipt): SigstoreBundle {
  const statement = buildStatement(receipt);
  return {
    mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
    verificationMaterial: {},
    dsseEnvelope: {
      payloadType: DSSE_PAYLOAD_TYPE,
      payload: Buffer.from(statementBytes(statement)).toString("base64"),
      signatures: [{ sig: "c2ln" }],
    },
  } as unknown as SigstoreBundle;
}

/** A verifier that answers with a fixed identity, or fails. */
export function fakeVerifier(identity: string | undefined, fail = false): BundleVerifier {
  return {
    async verify() {
      if (fail) {
        throw new Error("the signature is not valid");
      }
      return identity === undefined ? {} : { identity };
    },
  };
}

export async function append(
  store: EntryStore,
  receipt: Receipt,
  options: { identity?: string; now?: Date } = {},
): Promise<LogEntry> {
  const result = await appendReceipt(store, receipt, {
    bundle: makeBundle(receipt),
    identity: options.identity ?? REPO_IDENTITY,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return result.entry;
}
