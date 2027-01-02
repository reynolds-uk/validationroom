import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isPersonal, readWriteWay, type AccessCaller, type AccessEntry } from "@validationroom/core";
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

/**
 * The fields the owner has agreed each open way in may give, by name. Kept
 * only for what is open on purpose, and never with a value.
 */
export type SavedFields = Record<AccessCaller, Record<string, string[]>>;

/** What each part is called in the file. */
const GIVES: Record<AccessCaller, string> = {
  "a visitor": "what a visitor gets",
  "another user": "what another user gets",
};

export function emptyFields(): SavedFields {
  return { "a visitor": {}, "another user": {} };
}

export class MapFileError extends Error {}

function readMapFile(path: string): Record<string, unknown> | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    throw new MapFileError(`${path} isn't valid JSON. Put it right, or delete it to make a new one.`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new MapFileError(`${path} isn't an access map. Delete it to make a new one.`);
  }
  return parsed as Record<string, unknown>;
}

/** The fields the owner has agreed to. Empty for a map saved before 0.23.3, which didn't keep them. */
export function loadFields(path: string): SavedFields {
  const parsed = readMapFile(path) ?? {};
  const fields = emptyFields();
  for (const who of Object.keys(fields) as AccessCaller[]) {
    const part = parsed[GIVES[who]];
    if (typeof part !== "object" || part === null) {
      continue;
    }
    for (const [way, names] of Object.entries(part)) {
      if (typeof names !== "string") {
        throw new MapFileError(`${path}: "${way}" under "${GIVES[who]}" should be a list of field names, such as "id, name".`);
      }
      fields[who][way] = names.split(",").map((name) => name.trim()).filter((name) => name !== "");
    }
  }
  return fields;
}

/** The saved map, or undefined when there isn't one yet. Throws when the file can't be read as one. */
export function loadMap(path: string): SavedMap | undefined {
  const parsed = readMapFile(path);
  if (parsed === undefined) {
    return undefined;
  }
  const map = emptyMap();
  for (const who of Object.keys(map) as AccessCaller[]) {
    const part = parsed[who];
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

function sorted<T>(part: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(part).sort(([left], [right]) => left.localeCompare(right)));
}

function fieldLines(fields: SavedFields, who: AccessCaller): Record<string, Record<string, string>> {
  const lines = Object.entries(fields[who]).map(([way, names]): [string, string] => [way, [...names].sort().join(", ")]);
  return lines.length === 0 ? {} : { [GIVES[who]]: sorted(Object.fromEntries(lines)) };
}

export function mapText(map: SavedMap, fields: SavedFields = emptyFields()): string {
  return `${JSON.stringify(
    {
      about: ABOUT,
      "a visitor": sorted(map["a visitor"]),
      ...(Object.keys(map["another user"]).length === 0 ? {} : { "another user": sorted(map["another user"]) }),
      ...fieldLines(fields, "a visitor"),
      ...fieldLines(fields, "another user"),
    },
    null,
    2,
  )}\n`;
}

export function saveMap(path: string, map: SavedMap, fields: SavedFields = emptyFields()): void {
  writeFileSync(path, mapText(map, fields), "utf-8");
}

export interface MapChange extends AccessEntry {
  /**
   * What the saved map says. Undefined when the way in is new. "not asked" when the
   * map has the table and was made before changes to tables were tried (0.27).
   */
  before?: SavedState | "not asked";
}

/** Something open on purpose that now gives fields the owner hasn't agreed to. */
export interface GivesMore {
  way: string;
  who: AccessCaller;
  /** The new fields, those about people first. */
  added: string[];
}

export interface Comparison {
  /** Was closed when the map was saved and now answers, or now opens as a page. The one that matters. */
  opened: MapChange[];
  /** Open, and nobody has said it should be. Includes ways in that are new. */
  unconfirmed: MapChange[];
  onPurpose: AccessEntry[];
  /** Also in `onPurpose`. A warning and not a failure: the owner did say it's open. */
  givesMore: GivesMore[];
  closed: AccessEntry[];
  /** Closed now and open when the map was saved. */
  nowClosed: MapChange[];
  pages: AccessEntry[];
  unclear: MapChange[];
  /** In the saved map and no longer in the app. */
  gone: { way: string; who: AccessCaller }[];
}

/** True for a change to a table the saved map only ever asked to read. Nobody knows how long that has been open. */
function neverAsked(entry: AccessEntry, saved: SavedMap | undefined): boolean {
  const write = readWriteWay(entry.way);
  return write !== undefined && saved?.[entry.who][`table ${write.table}`] !== undefined;
}

/**
 * Compares what was found with the saved map. `publicRoutes` are those the
 * contract lists as public: the owner has already said they're meant to be open.
 */
export function compareMap(
  entries: readonly AccessEntry[],
  saved: SavedMap | undefined,
  publicRoutes: ReadonlySet<string> = new Set(),
  agreed: SavedFields = emptyFields(),
): Comparison {
  const result: Comparison = {
    opened: [],
    unconfirmed: [],
    onPurpose: [],
    givesMore: [],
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
    const known = before ?? (neverAsked(entry, saved) ? "not asked" : undefined);
    const change: MapChange = known === undefined ? { ...entry } : { ...entry, before: known };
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
      const added = addedFields(entry.fields, agreed[entry.who][entry.way]);
      if (added.length > 0) {
        result.givesMore.push({ way: entry.way, who: entry.who, added });
      }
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

const lastName = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** Fields in an answer that weren't agreed to. A record that is new is named by what is in it: "owner.email", without "owner". */
export function addedFields(now: readonly string[] | undefined, agreed: readonly string[] | undefined): string[] {
  if (now === undefined || agreed === undefined) {
    return [];
  }
  const known = new Set(agreed);
  const added = now.filter((name) => !known.has(name));
  return added
    .filter((name) => !added.some((other) => other.startsWith(`${name}.`)))
    .sort((left, right) => Number(isPersonal(lastName(right))) - Number(isPersonal(lastName(left))) || left.localeCompare(right));
}

/** Up to eight of them, for a sentence. */
export function fieldList(names: readonly string[]): string {
  return names.length <= 8 ? names.join(", ") : `${names.slice(0, 8).join(", ")} and ${names.length - 8} more`;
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

/**
 * The fields to save with that map. New fields are only added once the owner
 * agrees, so they are reported until then. A field missing from one answer is
 * kept, because an answer can vary with what is in the database.
 */
export function nextFields(
  entries: readonly AccessEntry[],
  next: SavedMap,
  agreed: SavedFields,
  meant: ReadonlySet<string> = new Set(),
  publicRoutes: ReadonlySet<string> = new Set(),
): SavedFields {
  const fields = emptyFields();
  for (const { way, who, state, fields: now } of entries) {
    const before = agreed[who][way];
    const onPurpose = next[who][way] === "open on purpose" || (who === "a visitor" && state === "open" && publicRoutes.has(way));
    if (!onPurpose) {
      continue;
    }
    const names =
      now === undefined || state !== "open"
        ? before
        : before === undefined
          ? now
          : meant.has(`${who} ${way}`)
            ? [...new Set([...before, ...now])].sort()
            : before;
    if (names !== undefined) {
      fields[who][way] = names;
    }
  }
  return fields;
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

const VERBS = { "add to": "add", change: "change", "delete from": "delete" } as const;
const ORDER = ["read", "add", "change", "delete"];

export const inWords = (items: readonly string[]): string =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;

/** One line for a person: a route, or everything one caller can do to one table. */
export interface Line<T> {
  way: string;
  who: string;
  /** "change and delete rows". Left out when there is only reading or a route, and `items[0].detail` says it. */
  can?: string;
  verbs: string[];
  items: T[];
}

/** Puts what one caller can do to one table together, so a table that is wide open is one line and not four. */
export function gathered<T extends { way: string; who: string; detail: string; before?: string }>(entries: readonly T[]): Line<T>[] {
  const lines = new Map<string, Line<T>>();
  for (const entry of entries) {
    const write = readWriteWay(entry.way);
    const way = write === undefined ? entry.way : `table ${write.table}`;
    const isTable = way.startsWith("table ");
    const key = `${entry.who}|${way}|${isTable ? (entry.before ?? "") : ""}`;
    const line = lines.get(key) ?? { way, who: entry.who, verbs: [], items: [] };
    line.items.push(entry);
    if (isTable) {
      line.verbs.push(write === undefined ? "read" : VERBS[write.write]);
    }
    lines.set(key, line);
  }
  for (const line of lines.values()) {
    line.verbs.sort((left, right) => ORDER.indexOf(left) - ORDER.indexOf(right));
    if (line.verbs.some((verb) => verb !== "read")) {
      const said = (words: string): boolean => line.items.some((item) => item.detail.includes(words));
      const special = [
        ...(said("in a test user's name") ? [["add", "add rows in another user's name"]] : []),
        ...(said("took a test user's row") ? [["change", "take other users' rows as their own"]] : []),
      ];
      const simple = line.verbs.filter((verb) => !special.some(([name]) => name === verb));
      line.can = inWords([...(simple.length === 0 ? [] : [`${inWords(simple)} rows`]), ...special.map(([, words]) => words ?? "")]);
    }
  }
  return [...lines.values()];
}

function list(entries: readonly AccessEntry[], limit: number): string {
  const names = gathered(entries).map(({ way, who, verbs }) => {
    const notes = [
      ...(verbs.length === 0 || verbs.length === ORDER.length || (verbs.length === 1 && verbs[0] === "read") ? [] : [verbs.join(", ")]),
      ...(who === "a visitor" ? [] : [who]),
    ];
    return notes.length === 0 ? way : `${way} (${notes.join("; ")})`;
  });
  return names.length <= limit
    ? names.join(", ")
    : `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

function row({ way, who, can, items }: Line<AccessEntry>, width: number): string {
  const first = items[0];
  const fields = items.find((item) => item.way === way)?.detail.split(": ")[1];
  const said =
    can === undefined
      ? `${who === "a visitor" ? "" : `${who}: `}${first?.detail ?? ""}`
      : `${who === "a visitor" ? "anyone" : "any signed-in user"} can ${can}${fields === undefined ? "" : `: ${fields}`}`;
  return `${way.padEnd(width)}  ${said}`;
}

/** What couldn't be told, with a table that gave the same reason every time on one line. */
function unclearRows(entries: readonly AccessEntry[], width: number): string[] {
  const rows = new Map<string, Set<string>>();
  for (const entry of entries) {
    const write = readWriteWay(entry.way);
    const way = write === undefined ? entry.way : `table ${write.table}`;
    const text = `${way.padEnd(width)}|${entry.detail}`;
    rows.set(text, (rows.get(text) ?? new Set()).add(entry.who));
  }
  return [...rows].map(([text, callers]) => {
    const at = text.indexOf("|");
    const only = callers.size === 1 && callers.has("another user") ? "another user: " : "";
    return `${text.slice(0, at)}  ${only}${text.slice(at + 1)}`;
  });
}

/** The map as a person reads it: what changed first, then what needs a look, then the rest in a line each. */
export function renderMap(
  name: string,
  comparison: Comparison,
  options: { style: Style; first: boolean; left?: readonly string[] },
): string[] {
  const { style } = options;
  const { opened, unconfirmed, onPurpose, givesMore, closed, nowClosed, pages, unclear, gone } = comparison;
  const all = [...opened, ...unconfirmed, ...givesMore, ...unclear];
  const width = Math.min(44, Math.max(0, ...all.map((entry) => entry.way.replace(/^(?:add to|change|delete from) (?=table )/, "").length)));
  const lines = [style.bold(`Who can reach what: ${name}`), ""];

  if (opened.length > 0) {
    lines.push(style.red(`  ${SYMBOLS.fail} Opened up since the last map (${opened.length})`));
    for (const line of gathered(opened)) {
      lines.push(`    ${row(line, width)}. It was closed before`);
    }
    lines.push("");
  }
  if (unconfirmed.length > 0) {
    lines.push(style.amber(`  ${SYMBOLS.warn} Open, and nobody has said it should be (${unconfirmed.length})`));
    for (const line of gathered(unconfirmed)) {
      const before = line.items[0]?.before;
      const fresh = options.first ? "" : before === undefined ? ". New since the last map" : before === "not asked" ? ". Not asked about until now" : "";
      lines.push(`    ${row(line, width)}${fresh}`);
    }
    lines.push("");
  }
  if (givesMore.length > 0) {
    lines.push(style.amber(`  ${SYMBOLS.warn} Open on purpose, and gives more than you agreed to (${givesMore.length})`));
    for (const item of givesMore) {
      lines.push(`    ${item.way.padEnd(width)}  ${item.who === "a visitor" ? "" : `${item.who}: `}now also gives ${fieldList(item.added)}`);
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
    const rows = unclearRows(unclear, width);
    rows.slice(0, 8).forEach((text) => lines.push(style.dim(`    ${text}`)));
    if (rows.length > 8) {
      lines.push(style.dim(`    and ${rows.length - 8} more`));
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
