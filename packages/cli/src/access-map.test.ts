import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AccessEntry, AccessState } from "@validationroom/core";
import { compareMap, emptyMap, loadMap, mapText, needsOwner, nextMap, renderMap, saveMap, type SavedState } from "./access-map.js";
import { makeStyle } from "./style.js";

const entry = (way: string, state: AccessState, detail = "answered with id"): AccessEntry => ({ way, who: "a visitor", state, detail });
const saved = (ways: Record<string, SavedState>) => ({ ...emptyMap(), "a visitor": ways });

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("compareMap", () => {
  it("reports what was closed and now answers, or now opens as a page", () => {
    const comparison = compareMap(
      [entry("GET /api/invoices", "open"), entry("GET /account", "page"), entry("GET /api/notes", "closed")],
      saved({ "GET /api/invoices": "closed", "GET /account": "closed", "GET /api/notes": "closed" }),
    );
    expect(comparison.opened.map((change) => change.way)).toEqual(["GET /account", "GET /api/invoices"]);
    expect(comparison.unconfirmed).toEqual([]);
    expect(needsOwner(comparison)).toBe(true);
  });

  it("asks about what is open until the owner has said so, in the map or the contract", () => {
    const entries = [entry("GET /api/a", "open"), entry("GET /api/b", "open"), entry("GET /api/c", "open")];
    const comparison = compareMap(entries, saved({ "GET /api/a": "open on purpose", "GET /api/b": "open" }), new Set(["GET /api/c"]));
    expect(comparison.onPurpose.map((item) => item.way)).toEqual(["GET /api/a", "GET /api/c"]);
    expect(comparison.unconfirmed.map((item) => item.way)).toEqual(["GET /api/b"]);
  });

  it("puts answers about people first", () => {
    const comparison = compareMap(
      [entry("GET /api/a", "open", "answered with 2 items: colour, id"), entry("GET /api/z", "open", "answered with 2 items: email, id")],
      undefined,
    );
    expect(comparison.unconfirmed.map((item) => item.way)).toEqual(["GET /api/z", "GET /api/a"]);
  });

  it("says what closed and what has gone", () => {
    const comparison = compareMap([entry("GET /api/a", "closed")], saved({ "GET /api/a": "open", "GET /api/old": "closed" }));
    expect(comparison.nowClosed.map((item) => item.way)).toEqual(["GET /api/a"]);
    expect(comparison.gone).toEqual([{ way: "GET /api/old", who: "a visitor" }]);
    expect(needsOwner(comparison)).toBe(false);
  });
});

describe("nextMap", () => {
  it("keeps the closed line of something that opened until the owner agrees", () => {
    const before = saved({ "GET /api/invoices": "closed" });
    const now = [entry("GET /api/invoices", "open")];
    const ignored = nextMap(now, before);
    expect(ignored["a visitor"]).toEqual({ "GET /api/invoices": "closed" });
    // So it is still reported on the next run.
    expect(compareMap(now, ignored).opened).toHaveLength(1);
    expect(nextMap(now, before, new Set(["a visitor GET /api/invoices"]))["a visitor"]).toEqual({
      "GET /api/invoices": "open on purpose",
    });
  });

  it("keeps what was known when nothing was learnt, and never records a guess", () => {
    const before = saved({ "GET /api/a": "closed" });
    expect(nextMap([entry("GET /api/a", "unclear"), entry("GET /api/b", "unclear")], before)["a visitor"]).toEqual({
      "GET /api/a": "closed",
    });
  });
});

describe("the file", () => {
  it("is the same text for the same app, one line for each way in", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-map-"));
    dirs.push(dir);
    const path = join(dir, "validationroom.map.json");
    expect(loadMap(path)).toBeUndefined();
    saveMap(path, saved({ "GET /b": "closed", "GET /a": "open" }));
    expect(loadMap(path)).toEqual(saved({ "GET /a": "open", "GET /b": "closed" }));
    expect(mapText(saved({ "GET /b": "closed", "GET /a": "open" }))).toBe(mapText(saved({ "GET /a": "open", "GET /b": "closed" })));
    expect(mapText(saved({ "GET /a": "open" }))).toContain('    "GET /a": "open"\n');
  });

  it("refuses a state it doesn't know, so a typo can't pass for approval", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-map-"));
    dirs.push(dir);
    const path = join(dir, "validationroom.map.json");
    writeFileSync(path, JSON.stringify({ "a visitor": { "GET /a": "opened" } }));
    expect(() => loadMap(path)).toThrow(/"GET \/a" is "opened"/);
    writeFileSync(path, "{");
    expect(() => loadMap(path)).toThrow(/isn't valid JSON/);
  });
});

describe("renderMap", () => {
  it("puts what changed first and names what it couldn't tell", () => {
    const text = renderMap(
      "shop",
      compareMap(
        [entry("GET /api/invoices", "open", "answered with 3 items: email"), entry("GET /admin", "page"), entry("GET /api/x", "unclear", "broke (500)")],
        saved({ "GET /api/invoices": "closed" }),
      ),
      { style: makeStyle(false), first: false, left: ["POST /api/invoices"] },
    ).join("\n");
    expect(text.indexOf("Opened up since the last map")).toBeLessThan(text.indexOf("Couldn't tell"));
    expect(text).toContain("It was closed before");
    expect(text).toContain("Look at this page in a private window (1)  GET /admin");
    expect(text).toContain("broke (500)");
    expect(text).toContain("Not asked, because asking changes something (1)  POST /api/invoices");
    expect(text).not.toMatch(/secure|safe\b/i);
  });
});
