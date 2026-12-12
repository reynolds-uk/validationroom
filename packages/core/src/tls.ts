import { isIP } from "node:net";
import { connect, type ConnectionOptions } from "node:tls";

// Passive TLS inspection: the same handshakes a browser makes, no request
// sent, no login, no data. Used by the tls rule (against the URL the contract
// names) and by `validationroom pqc`. Results describe what the endpoint
// offered to this client at this moment, nothing more.

/** The hybrid post-quantum key exchange in RFC 10024, the one browsers offer. */
export const PQ_GROUP = "X25519MLKEM768";

export interface TlsFacts {
  host: string;
  port: number;
  reachable: boolean;
  error?: string;
  /** TLS version negotiated with default client settings. */
  protocol?: string;
  /** True when the endpoint completed a handshake offering only the PQ group. Null: this client can't offer it. */
  pqKeyExchange: boolean | null;
  /** True when TLS 1.0 or 1.1 was accepted. Null: this client can't offer them. */
  legacyAccepted: boolean | null;
  certificate?: {
    keyType: string;
    keyBits?: number;
    validTo: string;
    trusted: boolean;
  };
  /** The OpenSSL version that made the handshakes. ML-KEM needs 3.5 or later. */
  openssl: string;
  checkedAt: string;
}

interface Handshake {
  ok: boolean;
  protocol?: string;
  error?: string;
  /** The error came from this client's own settings, not the endpoint. */
  local?: boolean;
  /** The endpoint answered, but its certificate didn't verify. */
  untrusted?: boolean;
  certificate?: TlsFacts["certificate"];
}

/** Errors that mean this client couldn't make the offer, so nothing was learned. */
export function isLocalTlsError(message: string): boolean {
  return /failed to set ecdh curve|no protocols available|unsupported protocol|no ciphers available|no suitable|invalid ecdh/i.test(
    message,
  );
}

/** Node's codes for a certificate that didn't verify. */
export function isCertificateError(code: string | undefined): boolean {
  return (
    code !== undefined &&
    (/^(CERT_|UNABLE_TO_(GET|VERIFY)|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT)/.test(code) ||
      code === "ERR_TLS_CERT_ALTNAME_INVALID")
  );
}

function handshake(
  host: string,
  port: number,
  address: string | undefined,
  options: ConnectionOptions,
  timeoutMs: number,
): Promise<Handshake> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: Handshake): void => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    let socket: ReturnType<typeof connect>;
    try {
      socket = connect({
        host: address ?? host,
        port,
        ...(isIP(host) === 0 ? { servername: host } : {}),
        // Certificates are always verified. An endpoint whose certificate
        // doesn't verify is reported as such, and nothing more is inspected.
        ...options,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finish({ ok: false, error: message, local: isLocalTlsError(message) });
      return;
    }
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      finish({ ok: false, error: `No answer within ${timeoutMs / 1000}s.` });
    });
    socket.once("secureConnect", () => {
      const peer = socket.getPeerX509Certificate();
      const key = peer?.publicKey;
      const protocol = socket.getProtocol() ?? undefined;
      finish({
        ok: true,
        ...(protocol === undefined ? {} : { protocol }),
        ...(peer === undefined || key === undefined
          ? {}
          : {
              certificate: {
                keyType: key.asymmetricKeyType ?? "unknown",
                ...(key.asymmetricKeyDetails?.modulusLength === undefined
                  ? {}
                  : { keyBits: key.asymmetricKeyDetails.modulusLength }),
                validTo: new Date(peer.validTo).toISOString(),
                trusted: socket.authorized,
              },
            }),
      });
      socket.end();
    });
    socket.once("error", (error: Error & { code?: string }) => {
      finish({
        ok: false,
        error: error.message,
        local: isLocalTlsError(error.message),
        untrusted: isCertificateError(error.code),
      });
    });
  });
}

/**
 * Makes three handshakes with the endpoint: one with default settings, one
 * offering only the post-quantum hybrid group, and one offering only TLS 1.0
 * and 1.1. `address` pins the IP to connect to (the hostname is still sent as
 * SNI), so a caller that has vetted the address can't be redirected by DNS.
 */
export async function inspectTls(
  host: string,
  options: { port?: number; address?: string; timeoutMs?: number } = {},
): Promise<TlsFacts> {
  const port = options.port ?? 443;
  const timeoutMs = options.timeoutMs ?? 6000;
  const base = {
    host,
    port,
    openssl: process.versions.openssl ?? "unknown",
    checkedAt: new Date().toISOString(),
  };

  const standard = await handshake(host, port, options.address, {}, timeoutMs);
  if (!standard.ok && standard.untrusted === true) {
    // It answered, but a browser wouldn't trust it, so nothing else is checked.
    return {
      ...base,
      reachable: true,
      error: `The certificate doesn't verify: ${standard.error ?? "unknown reason"}`,
      pqKeyExchange: null,
      legacyAccepted: null,
    };
  }
  if (!standard.ok) {
    return {
      ...base,
      reachable: false,
      ...(standard.error === undefined ? {} : { error: standard.error }),
      pqKeyExchange: null,
      legacyAccepted: null,
    };
  }

  const pq = await handshake(
    host,
    port,
    options.address,
    { ecdhCurve: PQ_GROUP, minVersion: "TLSv1.3" },
    timeoutMs,
  );
  const legacy = await handshake(
    host,
    port,
    options.address,
    { minVersion: "TLSv1", maxVersion: "TLSv1.1", ciphers: "DEFAULT@SECLEVEL=0" },
    timeoutMs,
  );

  return {
    ...base,
    reachable: true,
    ...(standard.protocol === undefined ? {} : { protocol: standard.protocol }),
    pqKeyExchange: pq.ok ? true : pq.local === true ? null : false,
    legacyAccepted: legacy.ok ? true : legacy.local === true ? null : false,
    ...(standard.certificate === undefined ? {} : { certificate: standard.certificate }),
  };
}

/** The host of a URL or bare hostname, or undefined if it isn't one. */
export function hostOf(target: string): string | undefined {
  const text = target.trim();
  if (text.length === 0) {
    return undefined;
  }
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return url.protocol === "https:" && url.hostname.length > 0 ? url.hostname : undefined;
  } catch {
    return undefined;
  }
}

/** False for loopback, private, link-local and other non-public addresses. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) {
      return isPublicAddress(lower.slice(7));
    }
    return !(
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb") ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("ff")
    );
  }
  return false;
}

export type ReadinessLevel = "ready" | "not_yet" | "unknown";

/** One line per finding, in plain words, for terminals and pages. */
export function describeTls(facts: TlsFacts): {
  pq: ReadinessLevel;
  lines: { level: "pass" | "transition" | "fail" | "unknown"; text: string }[];
} {
  if (!facts.reachable) {
    return {
      pq: "unknown",
      lines: [{ level: "unknown", text: `Couldn't connect: ${facts.error ?? "no answer"}.` }],
    };
  }
  const lines: { level: "pass" | "transition" | "fail" | "unknown"; text: string }[] = [];
  lines.push(
    facts.pqKeyExchange === true
      ? { level: "pass", text: `Offers post-quantum key exchange (${PQ_GROUP}, RFC 10024).` }
      : facts.pqKeyExchange === false
        ? {
            level: "transition",
            text: `Doesn't offer post-quantum key exchange (${PQ_GROUP}) yet. Traffic recorded today could be decrypted later.`,
          }
        : {
            level: "unknown",
            text: `Couldn't test post-quantum key exchange: this machine's OpenSSL ${facts.openssl} can't offer it (needs 3.5 or later, as in Node 22.20+).`,
          },
  );
  lines.push(
    facts.protocol === "TLSv1.3"
      ? { level: "pass", text: "Uses TLS 1.3." }
      : { level: "transition", text: `Negotiated ${facts.protocol ?? "an unknown version"}, not TLS 1.3.` },
  );
  lines.push(
    facts.legacyAccepted === true
      ? { level: "fail", text: "Still accepts TLS 1.0 or 1.1, which are deprecated." }
      : facts.legacyAccepted === false
        ? { level: "pass", text: "Refuses TLS 1.0 and 1.1." }
        : { level: "unknown", text: "Couldn't test TLS 1.0 and 1.1 from this machine." },
  );
  if (facts.certificate !== undefined) {
    const { keyType, keyBits, trusted } = facts.certificate;
    const key = `${keyType.toUpperCase()}${keyBits === undefined ? "" : ` ${keyBits}`}`;
    lines.push({
      level: "transition",
      text:
        `Certificate key: ${key}, a classical algorithm, as almost every public certificate still is. ` +
        "Post-quantum certificates aren't issued by public authorities yet." +
        (trusted ? "" : " The chain didn't verify from this machine."),
    });
  }
  return {
    pq: facts.pqKeyExchange === true ? "ready" : facts.pqKeyExchange === false ? "not_yet" : "unknown",
    lines,
  };
}
