import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isPersonal, type AccessCaller, type AccessEntry } from "@validationroom/core";
import { SYMBOLS, type Style } from "./style.js";

// The saved access map, and what changed since it was saved. The file sits in
// the app's folder beside validationroom.yaml and is meant to be committed:
// one line for each way in, sorted, with no dates or counts, so a change to
// who can reach what is one changed line in a review.

export const MAP_FILE = "validationroom.map.json";

/** What the file says about one way in. "open on purpose" is the owner's word, never a guess. */
export type SavedState = "closed" | "page" | "open" | "open on purpose";

const STATES = new Set<string>(["closed", "page", "open", "open on purpose"]);

export type SavedMap = Record<AccessCaller, Record<string, SavedState>>;

const ABOUT =
  "Who can reach what in this app, found by asking it. Written by `npx validationroom map`. " +
  "\"open on purpose\" means the owner said so. https://validationroom.com/docs/map";

export function emptyMap(): SavedMap {
  return { "a visitor": {}, "another user": {} };
}

export class MapFileError extends Error {}

/** The saved map, or undefined when there isn't one yet. Throws when the file can't be read as one. */
export function loadMap(path: string): SavedMap | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    throw new MapFileError(`${path} isn't valid JSON. Put it right, or delete it to make a new one.`);
  }
  const map = emptyMap();
  if (typeof parsed !== "object" || parsed === null) {
    throw new MapFileError(`${path} isn't an access map. Delete it to make a new one.`);
  }
  for (const who of Object.keys(map) as AccessCaller[]) {
    const part = (parsed as Record<string, unknown>)[who];
    if (typeof part !== "object" || part === null) {
      continue;
    }
    for (const [way, state] of Object.entries(part)) {
      if (typeof state !== "string" || !STATES.has(state)) {
        throw new MapFileError(`${path}: "${way}" is "${String(state)}". Use ${[...STATES].map((item) => `"${item}"`).join(", ")}.`);
      }
      map[who][way] = state as SavedState;
    }
  }
  return map;
}

function sorted(part: Record<string, SavedState>): Record<string, SavedState> {
  return Object.fromEntries(Object.entries(part).sort(([left], [right]) => left.localeCompare(right)));
}

export function mapText(map: SavedMap): string {
  return `${JSON.stringify(
    {
      about: ABOUT,
      "a visitor": sorted(map["a visitor"]),
      ...(Object.keys(map["another user"]).length === 0 ? {} : { "another user": sorted(map["another user"]) }),
    },
    null,
    2,
  )}\n`;
}

export function saveMap(path: string, map: SavedMap): void {
  writeFileSync(path, mapText(map), "utf-8");
}

export interface MapChange extends AccessEntry {
  /** What the saved map says. Undefined when the way in is new. */
  before?: SavedState;
}

export interface Comparison {
  /** Was closed when the map was saved and now answers, or now opens as a page. The one that matters. */
  opened: MapChange[];
  /** Open, and nobody has said it should be. Includes ways in that are new. */
  unconfirmed: MapChange[];
  onPurpose: AccessEntry[];
  closed: AccessEntry[];
  /** Closed now and open when the map was saved. */
  nowClosed: MapChange[];
  pages: AccessEntry[];
  unclear: MapChange[];
  /** In the saved map and no longer in the app. */
  gone: { way: string; who: AccessCaller }[];
}

/**
 * Compares what was found with the saved map. `publicRoutes` are those the
 * contract lists as public: the owner has already said they're meant to be open.
 */
export function compareMap(
  entries: readonly AccessEntry[],
  saved: SavedMap | undefined,
  publicRoutes: ReadonlySet<string> = new Set(),
): Comparison {
  const result: Comparison = {
    opened: [],
    unconfirmed: [],
    onPurpose: [],
    closed: [],
    nowClosed: [],
    pages: [],
    unclear: [],
    gone: [],
  };
  const seen = new Set<string>();
  for (const entry of entries) {
    seen.add(`${entry.who} ${entry.way}`);
    const before = saved?.[entry.who][entry.way];
    const change: MapChange = before === undefined ? { ...entry } : { ...entry, before };
    const meant = before === "open on purpose" || (entry.who === "a visitor" && publicRoutes.has(entry.way));
    if (entry.state === "unclear") {
      result.unclear.push(change);
    } else if (entry.state === "closed") {
      result.closed.push(entry);
      if (before === "open" || before === "open on purpose") {
        result.nowClosed.push(change);
      }
    } else if (meant) {
      result.onPurpose.push(entry);
    } else if (before === "closed") {
      result.opened.push(change);
    } else if (entry.state === "page") {
      result.pages.push(entry);
    } else {
      result.unconfirmed.push(change);
    }
  }
  for (const who of Object.keys(saved ?? {}) as AccessCaller[]) {
    for (const way of Object.keys(saved?.[who] ?? {})) {
      if (!seen.has(`${who} ${way}`)) {
        result.gone.push({ way, who });
      }
    }
  }
  const byRisk = (left: AccessEntry, right: AccessEntry): number =>
    Number(personal(right)) - Number(personal(left)) || left.way.localeCompare(right.way);
  result.opened.sort(byRisk);
  result.unconfirmed.sort(byRisk);
  return result;
}

/** True when the answer had a field that usually holds something about a person. */
function personal(entry: AccessEntry): boolean {
  return entry.detail
    .split(/[:,]| and /)
    .slice(1)
    .some((field) => isPersonal(field.trim()));
}

/**
 * The map to save. Something that opened up since the last map keeps its old
 * line until the owner says it is meant to be open, so it is reported again
 * next time and can't become normal by being ignored.
 */
export function nextMap(
  entries: readonly AccessEntry[],
  saved: SavedMap | undefined,
  /** Ways the owner has just said are meant to be open, as "who way". */
  meant: ReadonlySet<string> = new Set(),
): SavedMap {
  const map = emptyMap();
  for (const entry of entries) {
    const before = saved?.[entry.who][entry.way];
    if (entry.state === "unclear") {
      // Nothing was learnt, so what was known stands.
      if (before !== undefined) {
        map[entry.who][entry.way] = before;
      }
    } else if (entry.state === "closed") {
      map[entry.who][entry.way] = "closed";
    } else if (meant.has(`${entry.who} ${entry.way}`) || before === "open on purpose") {
      map[entry.who][entry.way] = "open on purpose";
    } else if (before === "closed") {
      map[entry.who][entry.way] = "closed";
    } else {
      map[entry.who][entry.way] = entry.state;
    }
  }
  return map;
}

/** Whether anything needs the owner: something opened up, or is open and unconfirmed. */
export function needsOwner(comparison: Comparison): boolean {
  return comparison.opened.length + comparison.unconfirmed.length > 0;
}

/** Pages usually meant for someone who has signed in. A guess from the name, so it is only ever a suggestion to look. */
function soundsPrivate(way: string): boolean {
  return way
    .split("/")
    .some((part) =>
      /^(?:admin|account|accounts|dashboard|settings|profile|billing|orders|invoices|customers|clients|patients|members|users|staff|internal|inbox|messages|documents|reports)$/i.test(part),
    );
}

function list(entries: readonly AccessEntry[], limit: number): string {
  const names = entries.map((entry) => (entry.who === "a visitor" ? entry.way : `${entry.way} (${entry.who})`));
  return names.length <= limit
    ? names.join(", ")
    : `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

function row(entry: MapChange, width: number): string {
  const who = entry.who === "a visitor" ? "" : `${entry.who}: `;
  return `${entry.way.padEnd(width)}  ${who}${entry.detail}`;
}

/** The map as a person reads it: what changed first, then what needs a look, then the rest in a line each. */
export function renderMap(
  name: string,
  comparison: Comparison,
  options: { style: Style; first: boolean; left?: readonly string[] },
): string[] {
  const { style } = options;
  const { opened, unconfirmed, onPurpose, closed, nowClosed, pages, unclear, gone } = comparison;
  const all = [...opened, ...unconfirmed, ...unclear];
  const width = Math.min(44, Math.max(0, ...all.map((entry) => entry.way.length)));
  const lines = [style.bold(`Who can reach what: ${name}`), ""];

  if (opened.length > 0) {
    lines.push(style.red(`  ${SYMBOLS.fail} Opened up since the last map (${opened.length})`));
    for (const entry of opened) {
      lines.push(`    ${row(entry, width)}. It was closed before`);
    }
    lines.push("");
  }
  if (unconfirmed.length > 0) {
    lines.push(style.amber(`  ${SYMBOLS.warn} Open, and nobody has said it should be (${unconfirmed.length})`));
    for (const entry of unconfirmed) {
      const fresh = !options.first && entry.before === undefined ? ". New since the last map" : "";
      lines.push(`    ${row(entry, width)}${fresh}`);
    }
    lines.push("");
  }
  if (closed.length > 0) {
    lines.push(`  ${style.green(SYMBOLS.pass)} Closed (${closed.length})  ${style.dim(list(closed, 6))}`);
  }
  if (nowClosed.length > 0) {
    lines.push(`  ${style.green(SYMBOLS.pass)} Closed since the last map (${nowClosed.length})  ${style.dim(list(nowClosed, 6))}`);
  }
  if (onPurpose.length > 0) {
    lines.push(`  ${style.green(SYMBOLS.pass)} Open on purpose (${onPurpose.length})  ${style.dim(list(onPurpose, 6))}`);
  }
  if (pages.length > 0) {
    lines.push(
      `  ${style.grey(SYMBOLS.skip)} Pages that open (${pages.length})  ${style.dim(`${list(pages, 6)}. What they load comes from the routes, so check those`)}`,
    );
  }
  const look = pages.filter((entry) => soundsPrivate(entry.way));
  if (look.length > 0) {
    lines.push(
      `  ${style.amber(SYMBOLS.warn)} Look at ${look.length === 1 ? "this page" : "these pages"} in a private window (${look.length})  ${style.dim(`${list(look, 6)}. ${look.length === 1 ? "It opens" : "They open"} for anyone, and the name suggests ${look.length === 1 ? "it's" : "they're"} for people who have signed in`)}`,
    );
  }
  if (unclear.length > 0) {
    lines.push(`  ${style.grey(SYMBOLS.skip)} Couldn't tell (${unclear.length})`);
    for (const entry of unclear.slice(0, 8)) {
      lines.push(style.dim(`    ${row(entry, width)}`));
    }
    if (unclear.length > 8) {
      lines.push(style.dim(`    and ${unclear.length - 8} more`));
    }
  }
  const left = options.left ?? [];
  if (left.length > 0) {
    const shown = left.slice(0, 6).join(", ");
    lines.push(
      `  ${style.grey(SYMBOLS.skip)} Not asked, because asking changes something (${left.length})  ` +
        style.dim(`${shown}${left.length > 6 ? ` and ${left.length - 6} more` : ""}`),
    );
  }
  if (gone.length > 0) {
    lines.push(`  ${style.grey(SYMBOLS.skip)} No longer in the app (${gone.length})  ${style.dim(gone.slice(0, 6).map((item) => item.way).join(", "))}`);
  }
  return lines;
}
