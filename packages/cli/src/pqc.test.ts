import { describe, expect, it } from "vitest";
import type { TlsFacts } from "@validationroom/core";
import { renderPqc, runPqc } from "./pqc.js";
import { makeStyle } from "./style.js";

const READY: TlsFacts = {
  host: "example.com",
  port: 443,
  reachable: true,
  protocol: "TLSv1.3",
  pqKeyExchange: true,
  legacyAccepted: false,
  certificate: { keyType: "ec", validTo: "2027-03-01T00:00:00.000Z", trusted: true },
  openssl: "3.5.4",
  checkedAt: "2026-12-11T17:00:00.000Z",
};

describe("pqc", () => {
  it("says plainly what was found and what it doesn't show", () => {
    const text = renderPqc(READY, makeStyle(false)).join("\n");
    expect(text).toContain("Ready for post-quantum key exchange");
    expect(text).toContain("Offers post-quantum key exchange (X25519MLKEM768, RFC 10024).");
    expect(text).toContain("Refuses TLS 1.0 and 1.1.");
    expect(text).toContain("Certificate key: EC, a classical algorithm");
    expect(text).toContain("not a certification");
    expect(text).not.toMatch(/quantum[- ]safe|secure|certified/i);
  });

  it("separates 'not offered' from 'couldn't test'", () => {
    const notYet = renderPqc({ ...READY, pqKeyExchange: false, legacyAccepted: true }, makeStyle(false));
    expect(notYet.join("\n")).toContain("Not offering post-quantum key exchange yet");
    expect(notYet.join("\n")).toContain("Still accepts TLS 1.0 or 1.1");
    const unknown = renderPqc({ ...READY, pqKeyExchange: null, openssl: "3.0.15" }, makeStyle(false));
    expect(unknown.join("\n")).toContain("OpenSSL 3.0.15 can't offer it");
  });

  it("takes a URL or a bare host, and refuses anything else", async () => {
    const seen: string[] = [];
    const inspect = async (host: string) => {
      seen.push(host);
      return { ...READY, host };
    };
    const lines: string[] = [];
    expect(await runPqc(["pqc", "https://Example.com/path"], (l) => lines.push(l), makeStyle(false), inspect)).toBe(0);
    expect(await runPqc(["pqc", "example.org"], (l) => lines.push(l), makeStyle(false), inspect)).toBe(0);
    expect(seen).toEqual(["example.com", "example.org"]);
    expect(await runPqc(["pqc", "ftp://x"], (l) => lines.push(l), makeStyle(false), inspect)).toBe(2);
  });
});
