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

describe("tls rule, end to end with a stand-in inspector", () => {
  const rule: Rule = { id: "tls", type: "tls", url: "https://example.com/app" };

  function context(inspect?: (host: string) => Promise<typeof FACTS & { error?: string }>) {
    return {
      personas: {},
      anon: {} as never,
      http: {} as never,
      ...(inspect === undefined ? {} : { tls: { inspect } }),
    } as unknown as Parameters<typeof tlsPlugin.run>[1];
  }

  it("runs one handshake case for the rule's host and judges it", async () => {
    const [probeCase] = tlsPlugin.plan(rule, MODEL, []);
    expect(probeCase?.id).toBe("tls:example.com");
    const hosts: string[] = [];
    const seen = await tlsPlugin.run(probeCase!, context(async (host) => {
      hosts.push(host);
      return FACTS;
    }));
    expect(hosts).toEqual(["example.com"]);
    expect(seen.status).toBe(200);
    expect(tlsPlugin.judge(rule, [seen])).toMatchObject({ outcome: "not_reproduced", detail: expect.stringContaining("TLSv1.3") });
  });

  it("isn't tested when the host can't be reached, or the run may not make handshakes", async () => {
    const [probeCase] = tlsPlugin.plan(rule, MODEL, []);
    const unreachable = await tlsPlugin.run(probeCase!, context(async () => ({ ...FACTS, reachable: false, error: "refused" })));
    expect(tlsPlugin.judge(rule, [unreachable])).toEqual({ outcome: "not_tested", reason: "refused" });

    const blocked = await tlsPlugin.run(probeCase!, context());
    expect(tlsPlugin.judge(rule, [blocked]).reason).toMatch(/wasn't allowed to make TLS handshakes/);

    const [noHost] = tlsPlugin.plan({ id: "tls", type: "tls" }, MODEL, []);
    const nothing = await tlsPlugin.run(noHost!, context(async () => FACTS));
    expect(tlsPlugin.judge(rule, [nothing]).reason).toMatch(/set url on the rule/);
  });

  it("names what's missing, and judges only tls rules", () => {
    const legacy = tlsPlugin.judge(rule, [observation({ ...FACTS, protocol: "TLSv1.2", legacyAccepted: true })]);
    expect(legacy.outcome).toBe("proven_fail");
    expect(legacy.detail).toContain("Missing: TLS 1.3, refusing TLS 1.0 and 1.1");
    const pqOffered = tlsPlugin.judge(rule, [observation({ ...FACTS, pqKeyExchange: true })]);
    expect(pqOffered.detail).toContain("offers post-quantum key exchange");
    expect(tlsPlugin.judge(rule, [observation({ ...FACTS, protocol: undefined })]).outcome).toBe("not_tested");
    expect(tlsPlugin.judge(rule, []).outcome).toBe("not_tested");
    expect(tlsPlugin.judge({ id: "x", type: "private", tables: ["public.t"] }, []).outcome).toBe("not_tested");
    expect(tlsPlugin.plan({ id: "x", type: "private", tables: ["public.t"] }, MODEL, [])).toEqual([]);
  });
});

