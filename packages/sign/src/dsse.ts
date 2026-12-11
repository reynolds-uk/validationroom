import {
  DSSE_PAYLOAD_TYPE,
  readStatement,
  statementBytes,
  type InTotoStatement,
} from "./statement.js";

export interface DsseSignature {
  keyid?: string;
  /** Base64 signature bytes. */
  sig: string;
}

export interface DsseEnvelope {
  payloadType: string;
  /** Base64 payload bytes. */
  payload: string;
  signatures: DsseSignature[];
}

/** Signs or verifies bytes. Implementations may be local keys or Sigstore. */
export interface Signer {
  keyid?: string;
  sign(payload: Uint8Array): Promise<Uint8Array>;
}

export interface Verifier {
  verify(payload: Uint8Array, signature: Uint8Array): Promise<boolean>;
}

/**
 * The DSSE pre-authentication encoding:
 * `DSSEv1 <len(type)> <type> <len(body)> <body>`, with lengths in bytes and
 * decimal. Everything is signed over this, not the bare payload.
 */
export function preAuthenticationEncoding(payloadType: string, payload: Uint8Array): Buffer {
  const type = Buffer.from(payloadType, "utf-8");
  const body = Buffer.from(payload);
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${type.length} `, "utf-8"),
    type,
    Buffer.from(` ${body.length} `, "utf-8"),
    body,
  ]);
}

export function createEnvelope(
  statement: InTotoStatement,
  signatures: DsseSignature[] = [],
): DsseEnvelope {
  return {
    payloadType: DSSE_PAYLOAD_TYPE,
    payload: statementBytes(statement).toString("base64"),
    signatures,
  };
}

/** Reads the statement back out of an envelope and checks its type. */
export function envelopeStatement(envelope: DsseEnvelope): InTotoStatement {
  if (envelope.payloadType !== DSSE_PAYLOAD_TYPE) {
    throw new Error(`Unsupported DSSE payload type "${envelope.payloadType}".`);
  }
  return readStatement(Buffer.from(envelope.payload, "base64"));
}

export function envelopeSigningBytes(envelope: DsseEnvelope): Buffer {
  return preAuthenticationEncoding(envelope.payloadType, Buffer.from(envelope.payload, "base64"));
}

/** Signs the envelope's PAE bytes and adds the signature. */
export async function signEnvelope(
  statement: InTotoStatement,
  signer: Signer,
): Promise<DsseEnvelope> {
  const envelope = createEnvelope(statement);
  const signature = await signer.sign(envelopeSigningBytes(envelope));
  envelope.signatures.push({
    ...(signer.keyid === undefined ? {} : { keyid: signer.keyid }),
    sig: Buffer.from(signature).toString("base64"),
  });
  return envelope;
}

/** Checks every signature over the envelope's PAE bytes. */
export async function verifyEnvelope(
  envelope: DsseEnvelope,
  verifier: Verifier,
): Promise<boolean[]> {
  const payload = envelopeSigningBytes(envelope);
  return Promise.all(
    envelope.signatures.map((signature) =>
      verifier.verify(payload, Buffer.from(signature.sig, "base64")),
    ),
  );
}
