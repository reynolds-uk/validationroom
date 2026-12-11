import type { Receipt } from "@validationroom/core/types";
import type { Bundle } from "sigstore";
import {
  buildStatement,
  DSSE_PAYLOAD_TYPE,
  statementBytes,
  type InTotoStatement,
} from "./statement.js";
import { isRecord } from "./util.js";

/** A Sigstore bundle: the DSSE envelope plus its verification material. */
export type SigstoreBundle = Bundle;

/** A bundle known to carry a DSSE envelope (a receipt attestation). */
export type DsseSigstoreBundle = SigstoreBundle & {
  dsseEnvelope: NonNullable<SigstoreBundle["dsseEnvelope"]>;
};

export interface SigstoreSignOptions {
  /** An OIDC token. When omitted, Sigstore reads one from the environment. */
  identityToken?: string;
}

export interface SigstoreVerifyOptions {
  certificateIssuer?: string;
  certificateIdentityURI?: string;
  /**
   * Where Sigstore caches its trust root. The default is under the home
   * folder, which serverless hosts such as Vercel make read-only, so a server
   * passes a folder under the system temp folder.
   */
  tufCachePath?: string;
}

export interface BundleIdentity {
  /** The certificate's subject alternative name, when the bundle has one. */
  identity?: string;
}

/** Verifies a signed receipt. Injected so tests never need the Sigstore network. */
export interface BundleVerifier {
  verify(bundle: SigstoreBundle): Promise<BundleIdentity>;
}

/** True when a JSON value looks like a Sigstore bundle with a DSSE envelope. */
export function isSigstoreBundle(value: unknown): value is DsseSigstoreBundle {
  if (!isRecord(value) || typeof value["mediaType"] !== "string") {
    return false;
  }
  const envelope = value["dsseEnvelope"];
  return (
    isRecord(envelope) &&
    typeof envelope["payload"] === "string" &&
    typeof envelope["payloadType"] === "string" &&
    Array.isArray(envelope["signatures"])
  );
}

/**
 * Signs an in-toto statement with Sigstore keyless. It reads the OIDC token
 * from the environment (GitHub Actions) unless one is given, so it only works
 * where an identity is available.
 */
export async function signStatementWithSigstore(
  statement: InTotoStatement,
  options: SigstoreSignOptions = {},
): Promise<SigstoreBundle> {
  const { attest } = await import("sigstore");
  return attest(
    statementBytes(statement),
    DSSE_PAYLOAD_TYPE,
    options.identityToken === undefined ? {} : { identityToken: options.identityToken },
  );
}

/** Builds the statement for a receipt and signs it with Sigstore keyless. */
export async function signReceiptWithSigstore(
  receipt: Receipt,
  options: SigstoreSignOptions = {},
): Promise<SigstoreBundle> {
  return signStatementWithSigstore(buildStatement(receipt), options);
}

/**
 * The real Sigstore verifier. It fetches the public trust root, so callers
 * that need to work offline should pass their own verifier.
 */
export function createSigstoreVerifier(options: SigstoreVerifyOptions = {}): BundleVerifier {
  return {
    async verify(bundle): Promise<BundleIdentity> {
      const { verify } = await import("sigstore");
      const signer = await verify(bundle, options);
      const identity = signer.identity?.subjectAlternativeName;
      return identity === undefined ? {} : { identity };
    },
  };
}
