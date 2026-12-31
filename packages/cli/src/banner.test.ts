import { describe, expect, it } from "vitest";
import { banner, canDrawBlocks, colourDepth, halfBlocks, pixels } from "./banner.js";
import { summariseLine } from "./main.js";
import { makeStyle } from "./style.js";

const ESC = "\u001b[";
const SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const plain = (lines: string[]) => lines.map((line) => line.replaceAll(SGR, ""));

describe("the block letters", () => {
  it("draws each letter five pixels high, one pixel apart", () => {
    const rows = pixels("VR");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe("#...#.###.");
    expect(() => pixels("Q")).toThrow('No glyph for "Q"');
  });

  it("packs two pixel rows into each line with half blocks", () => {
    expect(halfBlocks(["#.#.", "##..", "..#."])).toEqual(["█▄▀", "  ▀"]);
  });
});

describe("banner", () => {
  const base = { version: "0.11.0", depth: "none" as const, unicode: true };

  it("puts the name on one line in a standard terminal, with the tick and the version", () => {
    const lines = banner({ ...base, columns: 100 }) ?? [];
    expect(lines).toHaveLength(6);
    expect(lines[1]).toContain("▄█▀");
    expect(lines[1]).toMatch(/█ {3}█ ▄▀▀▄ █ {4}▀█▀/);
    expect(lines[4]).toContain("0.11.0 · free and open source");
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(100);
  });

  it("breaks the name over two lines when the window is narrower", () => {
    const lines = banner({ ...base, columns: 70 }) ?? [];
    expect(lines).toHaveLength(9);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(70);
  });

  it("gives way to the small mark when it can't be drawn", () => {
    expect(banner({ ...base, columns: 40 })).toBeUndefined();
    expect(banner({ ...base, columns: 100, unicode: false })).toBeUndefined();
  });

  it("colours only as far as the terminal can show, and draws the same shapes", () => {
    const none = banner({ ...base, columns: 100 }) ?? [];
    expect(none.join("\n")).not.toContain(ESC);
    const basic = banner({ ...base, columns: 100, depth: "basic" }) ?? [];
    expect(basic.join("\n")).toContain(`${ESC}32m`);
    const rich = banner({ ...base, columns: 100, depth: "256" }) ?? [];
    expect(rich.join("\n")).toContain(`${ESC}38;5;`);
    const truecolor = banner({ ...base, columns: 100, depth: "truecolor" }) ?? [];
    expect(truecolor.join("\n")).toContain(`${ESC}38;2;70;167;88m`);
    for (const coloured of [basic, rich, truecolor]) {
      expect(plain(coloured)).toEqual(none);
    }
  });
});

describe("colourDepth", () => {
  it("reads COLORTERM and TERM, and gives none without colour", () => {
    expect(colourDepth({ COLORTERM: "truecolor" }, true)).toBe("truecolor");
    expect(colourDepth({ COLORTERM: "24bit" }, true)).toBe("truecolor");
    expect(colourDepth({ TERM: "xterm-256color" }, true)).toBe("256");
    expect(colourDepth({ TERM: "xterm" }, true)).toBe("basic");
    expect(colourDepth({ COLORTERM: "truecolor" }, false)).toBe("none");
  });
});

describe("canDrawBlocks", () => {
  it("trusts UTF-8 terminals and modern Windows ones, not dumb terminals", () => {
    expect(canDrawBlocks({ LANG: "en_GB.UTF-8" }, "darwin")).toBe(true);
    expect(canDrawBlocks({}, "linux")).toBe(true);
    expect(canDrawBlocks({ LANG: "C" }, "linux")).toBe(false);
    expect(canDrawBlocks({ TERM: "dumb", LANG: "en_GB.UTF-8" }, "linux")).toBe(false);
    expect(canDrawBlocks({ WT_SESSION: "1" }, "win32")).toBe(true);
    expect(canDrawBlocks({}, "win32")).toBe(false);
  });
});

describe("summariseLine", () => {
  it("says the totals in words", () => {
    const summary = { proven_fail: 1, not_reproduced: 3, advisory: 1, not_tested: 0, not_applicable: 0 };
    expect(summariseLine(summary)).toBe("Results: 1 failed · 3 held · 0 not tested · 1 note");
    expect(summariseLine({ ...summary, not_applicable: 2, advisory: 4 })).toBe(
      "Results: 1 failed · 3 held · 0 not tested · 2 not applicable · 4 notes",
    );
    const coloured = summariseLine(summary, makeStyle(true));
    expect(coloured).toContain(`${ESC}31m1 failed`);
    expect(coloured).toContain(`${ESC}32m3 held`);
  });
});
