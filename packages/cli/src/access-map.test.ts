import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AccessEntry, AccessState } from "@validationroom/core";
import { addedFields, compareMap, emptyFields, emptyMap, loadFields, loadMap, mapText, needsOwner, nextFields, nextMap, renderMap, saveMap, type SavedState } from "./access-map.js";
import { makeStyle } from "./style.js";

const entry = (way: string, state: AccessState, detail = "answered with id"): AccessEntry => ({ way, who: "a visitor", state, detail });
const saved = (ways: Record<string, SavedState>) => ({ ...emptyMap(), "a visitor": ways });

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("fields of what is open on purpose", () => {
  const people = (fields?: string[]): AccessEntry => ({ ...entry("GET /api/people", "open"), ...(fields === undefined ? {} : { fields }) });
  const map = saved({ "GET /api/people": "open on purpose", "GET /api/notes": "closed" });
  const agreed = { ...emptyFields(), "a visitor": { "GET /api/people": ["id", "name"] } };

  it("says when one gives more than was agreed, people first, and doesn't fail for it", () => {
    const comparison = compareMap([people(["id", "colour", "email", "owner", "owner.phone"])], map, new Set(), agreed);
    expect(comparison.givesMore).toEqual([{ way: "GET /api/people", who: "a visitor", added: ["email", "owner.phone", "colour"] }]);
    expect(needsOwner(comparison)).toBe(false);
    const text = renderMap("shop", comparison, { style: makeStyle(false), first: false }).join("\n");
    expect(text).toContain("Open on purpose, and gives more than you agreed to (1)");
    expect(text).toContain("GET /api/people  now also gives email, owner.phone, colour");
  });

  it("has nothing to say with no record, no fields, or fewer than before", () => {
    expect(compareMap([people(["id", "email"])], map).givesMore).toEqual([]);
    expect(compareMap([people()], map, new Set(), agreed).givesMore).toEqual([]);
    expect(compareMap([people(["id"])], map, new Set(), agreed).givesMore).toEqual([]);
    expect(addedFields(["id"], undefined)).toEqual([]);
  });

  it("records them once, and adds to them only when the owner agrees", () => {
    const wider = [people(["email", "id"])];
    expect(nextFields(wider, map, emptyFields())["a visitor"]).toEqual({ "GET /api/people": ["email", "id"] });
    expect(nextFields(wider, map, agreed)["a visitor"]).toEqual(agreed["a visitor"]);
    expect(nextFields(wider, map, agreed, new Set(["a visitor GET /api/people"]))["a visitor"]).toEqual({ "GET /api/people": ["email", "id", "name"] });
    // An answer with nothing in it today isn't a reason to forget.
    expect(nextFields([people()], map, agreed)["a visitor"]).toEqual(agreed["a visitor"]);
    // Only for what is open on purpose, in the map or in the contract.
    expect(nextFields(wider, saved({ "GET /api/people": "open" }), agreed)["a visitor"]).toEqual({});
    expect(nextFields(wider, saved({ "GET /api/people": "open" }), emptyFields(), new Set(), new Set(["GET /api/people"]))["a visitor"]).toEqual({
      "GET /api/people": ["email", "id"],
    });
  });

  it("are kept in the same file, apart from the states, and an older file reads as having none", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-fields-"));
    dirs.push(dir);
    const path = join(dir, "validationroom.map.json");
    expect(loadFields(path)).toEqual(emptyFields());
    saveMap(path, map);
    expect(loadFields(path)).toEqual(emptyFields());
    expect(mapText(map)).not.toContain("gets");
    saveMap(path, map, agreed);
    expect(mapText(map, agreed)).toContain('"what a visitor gets": {\n    "GET /api/people": "id, name"\n  }');
    expect(loadFields(path)).toEqual(agreed);
    expect(loadMap(path)).toEqual(map);
    writeFileSync(path, JSON.stringify({ "a visitor": {}, "what a visitor gets": { "GET /a": 3 } }));
    expect(() => loadFields(path)).toThrow("should be a list of field names");
  });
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
