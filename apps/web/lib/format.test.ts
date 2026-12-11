import { describe, expect, it } from "vitest";

import { daysUntil, formatOrdinalDate, shortCommit } from "./format";

describe("formatOrdinalDate", () => {
  it("uses the right ordinal suffix for each day", () => {
    expect(formatOrdinalDate("2026-12-01T10:00:00Z")).toBe("1st December 2026");
    expect(formatOrdinalDate("2026-12-02T10:00:00Z")).toBe("2nd December 2026");
    expect(formatOrdinalDate("2026-12-03T10:00:00Z")).toBe("3rd December 2026");
    expect(formatOrdinalDate("2026-12-11T10:00:00Z")).toBe("11th December 2026");
    expect(formatOrdinalDate("2026-12-21T10:00:00Z")).toBe("21st December 2026");
    expect(formatOrdinalDate("2026-12-22T10:00:00Z")).toBe("22nd December 2026");
    expect(formatOrdinalDate("2026-12-23T10:00:00Z")).toBe("23rd December 2026");
  });

  it("returns the input when the date cannot be read", () => {
    expect(formatOrdinalDate("not a date")).toBe("not a date");
  });
});

describe("shortCommit", () => {
  it("keeps the first seven characters", () => {
    expect(shortCommit("9f2c1e7a4b6d8c0f")).toBe("9f2c1e7");
  });
});

describe("daysUntil", () => {
  it("counts whole days forward and goes negative once the date has passed", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    expect(daysUntil("2026-12-11T12:00:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-09T12:00:00Z", now)).toBe(-1);
  });

  it("rounds up, so a part-day left is one and a part-day past is zero", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    expect(daysUntil("2026-12-11T11:00:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-10T13:00:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-10T11:00:00Z", now)).toBe(0);
    expect(daysUntil("not a date", now)).toBe(0);
  });
});
