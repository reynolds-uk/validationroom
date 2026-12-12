import { describe, expect, it } from "vitest";
import { hostOf, isCertificateError, isLocalTlsError, isPublicAddress } from "./tls.js";
import { tlsPlugin } from "./plugin/checks-tls.js";
import type { ProbeObservation } from "./plugin/types.js";
import type { AppModel } from "./types/app-model.js";
import type { Rule } from "./types/contract.js";

describe("tls helpers", () => {
  it("recognises a certificate that didn't verify", () => {
    for (const code of [
      "CERT_HAS_EXPIRED",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "ERR_TLS_CERT_ALTNAME_INVALID",
    ]) {
      expect(isCertificateError(code), code).toBe(true);
    }
    expect(isCertificateError("ECONNREFUSED")).toBe(false);
    expect(isCertificateError(undefined)).toBe(false);
  });

  it("reads hosts from URLs and bare names", () => {
    expect(hostOf("https://app.example.com/login")).toBe("app.example.com");
    expect(hostOf("example.com")).toBe("example.com");
    expect(hostOf("http://example.com")).toBeUndefined();
    expect(hostOf("")).toBeUndefined();
  });

  it("knows which addresses are public", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "100.64.0.1"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ["76.76.21.21", "2606:4700::6810:84e5", "8.8.8.8"]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    expect(isPublicAddress("example.com")).toBe(false);
  });

  it("tells this client's limits from the endpoint's", () => {
    expect(isLocalTlsError("Failed to set ECDH curve")).toBe(true);
    expect(isLocalTlsError("no protocols available")).toBe(true);
    expect(isLocalTlsError("tlsv1 alert protocol version")).toBe(false);
  });
});

const MODEL = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

function observation(body: unknown): ProbeObservation {
  return {
    case: "tls:example.com",
    persona: "anon",
    operation: "handshake",
    request: "TLS handshakes with example.com:443",
    status: 200,
    fingerprint: { type: "object" },
    markers: [],
    count: 1,
    body,
  };
}

const FACTS = {
  host: "example.com",
  port: 443,
  reachable: true,
  protocol: "TLSv1.3",
  pqKeyExchange: false,
  legacyAccepted: false,
  openssl: "3.5.4",
  checkedAt: "2026-12-11T17:00:00.000Z",
};

describe("tls rule", () => {
  it("passes by default without post-quantum, and fails when the contract requires it", () => {
    const rule: Rule = { id: "tls", type: "tls", url: "https://example.com" };
    expect(tlsPlugin.judge(rule, [observation(FACTS)]).outcome).toBe("not_reproduced");
    const strict: Rule = { ...rule, require: ["pq_key_exchange", "tls13"] };
    const judged = tlsPlugin.judge(strict, [observation(FACTS)]);
    expect(judged.outcome).toBe("proven_fail");
    expect(judged.detail).toContain("Missing: post-quantum key exchange (X25519MLKEM768)");
  });

  it("is not tested when this machine can't make the offer", () => {
    const rule: Rule = { id: "tls", type: "tls", url: "https://example.com", require: ["pq_key_exchange"] };
    expect(tlsPlugin.judge(rule, [observation({ ...FACTS, pqKeyExchange: null })]).outcome).toBe(
      "not_tested",
    );
  });

  it("plans nothing useful without a URL", () => {
    const [probeCase] = tlsPlugin.plan({ id: "tls", type: "tls" }, MODEL, []);
    expect(JSON.stringify(probeCase?.params)).toContain("set url on the rule or app.url");
  });
});
