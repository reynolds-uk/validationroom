import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  assertLoopbackUrl,
  isLoopbackUrl,
  LoopbackRefusedError,
  stripTrailingSlashes,
} from "./loopback.js";

// Property tests: thousands of generated addresses against the local-only guard
// (SPEC §3.2). If any remote address got through, a probe could reach it.

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];
const remoteDomain = fc
  .domain()
  .filter((domain) => !["localhost", "127.0.0.1"].includes(domain.toLowerCase()));
const scheme = fc.constantFrom("http", "https", "postgres", "postgresql");
const port = fc.integer({ min: 1, max: 65535 });
const word = fc.stringMatching(/^[A-Za-z0-9]{1,16}$/);

describe("the local-only guard, on generated addresses", () => {
  it("refuses every address on another host", () => {
    fc.assert(
      fc.property(scheme, remoteDomain, port, word, (s, host, p, path) => {
        expect(isLoopbackUrl(`${s}://${host}:${p}/${path}`)).toBe(false);
      }),
    );
  });

  it("refuses addresses that only look local", () => {
    fc.assert(
      fc.property(remoteDomain, fc.constantFrom(...LOOPBACK), (host, local) => {
        const tricks = [
          `http://${local}@${host}/`,
          `http://${local}.${host}/`,
          `http://${host}/${local}`,
          `http://${host}/?next=http://${local}`,
          `http://${host}#@${local}`,
          `http://user:${local}@${host}:5432/db`,
        ];
        for (const trick of tricks) {
          expect(isLoopbackUrl(trick), trick).toBe(false);
        }
      }),
    );
  });

  it("accepts every local address, with any port, path or credentials", () => {
    fc.assert(
      fc.property(scheme, fc.constantFrom(...LOOPBACK), port, word, word, (s, host, p, user, pass) => {
        expect(isLoopbackUrl(`${s}://${user}:${pass}@${host}:${p}/x`)).toBe(true);
      }),
    );
  });

  it("never puts a password in the refusal it gives", () => {
    fc.assert(
      fc.property(remoteDomain, fc.stringMatching(/^[A-Za-z0-9]{8,24}$/), (host, password) => {
        let message = "";
        try {
          assertLoopbackUrl(`postgresql://postgres:${password}@${host}:5432/postgres`, "database");
        } catch (error) {
          expect(error).toBeInstanceOf(LoopbackRefusedError);
          message = (error as Error).message;
        }
        expect(message).not.toBe("");
        expect(message).not.toContain(password);
      }),
    );
  });

  it("never throws on any string, and only accepts the local hosts", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        const accepted = isLoopbackUrl(value);
        if (accepted) {
          const host = new URL(value).hostname.toLowerCase();
          expect(["127.0.0.1", "localhost", "[::1]", "::1"]).toContain(host);
        }
      }),
    );
  });
});

describe("stripTrailingSlashes", () => {
  it("removes exactly the slashes at the end, in time that grows only with the length", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 0, max: 50 }), (value, slashes) => {
        const input = value + "/".repeat(slashes);
        const expected = input.replace(/\/+$/, "");
        expect(stripTrailingSlashes(input)).toBe(expected);
      }),
    );
    const long = `http://127.0.0.1${"/".repeat(100_000)}x`;
    const started = Date.now();
    expect(stripTrailingSlashes(long)).toBe(long);
    expect(Date.now() - started).toBeLessThan(100);
  });
});
