import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { statusMatches } from "./checks.js";

const status = fc.integer({ min: 100, max: 599 });

describe("status conditions, on generated statuses", () => {
  it("matches a class like 4xx exactly when the status is in it", () => {
    fc.assert(
      fc.property(status, fc.integer({ min: 1, max: 5 }), (code, klass) => {
        expect(statusMatches(`${klass}xx`, code)).toBe(Math.floor(code / 100) === klass);
      }),
    );
  });

  it("treats 'not' as the exact opposite", () => {
    fc.assert(
      fc.property(status, status, status, (code, a, b) => {
        const list = `${a}, ${b}`;
        expect(statusMatches(`not ${list}`, code)).toBe(!statusMatches(list, code));
      }),
    );
  });

  it("never matches a pattern it can't read, so a typo can't make a rule fail", () => {
    fc.assert(
      fc.property(
        status,
        fc.string().filter((text) => !/^\s*(not\s+)?[1-5]/i.test(text)),
        (code, junk) => {
          expect(statusMatches(junk, code)).toBe(false);
        },
      ),
    );
  });
});
