import type { ProbeContext, ScopedHttpClient } from "./context.js";
import { fingerprintOf, markersIn } from "./plugin/observation.js";
import type { SeedResult } from "./seed/index.js";
import type { AppModel } from "./types/app-model.js";

// The access map: who can reach what, found out by asking. Every entry comes
// from a request and the fixed code below, never from a model and never from
// reading the app's source. Only requests that read are sent. table-writes.ts
// tries changes to a Supabase table, and undoes them. What an answer held is
// described by its field names; no value from it is kept.

/**
 * - closed: refused, or sent somewhere else.
 * - open: answered with data, or with an empty result where data would be.
 * - page: a web page opened. What it shows once it has loaded wasn't judged.
 * - unclear: the answer doesn't say either way.
 */
export type AccessState = "closed" | "open" | "page" | "unclear";

export interface AccessEntry {
  /** "GET /api/notes", "table public.notes" for reading it, or "change table public.notes". */
  way: string;
  /** "a visitor" or "another user". */
  who: AccessCaller;
  state: AccessState;
  /** What came back, in a few words. Field names only, never values. */
  detail: string;
  /** Every field in an answer that got through, as sorted dotted paths. Left out when it had none, or too many to compare. */
  fields?: string[];
}

export type AccessCaller = "a visitor" | "another user";

export interface Answer {
  status: number;
  /** Where a redirect goes, when there is one. */
  location?: string | undefined;
  body: string;
}

/** The made-up id sent where a path has a variable part. */
export const MADE_UP_ID = "validationroom";

const REFUSAL =
  /\b(?:unauthori[sz]ed|unauthenticated|not authenticated|not (?:signed|logged) in|forbidden|access denied|permission denied|(?:must|need to|please) (?:be |)(?:sign|log)(?:ed)?[ -]?in|(?:sign|log)[ -]?in required|authentication required|invalid (?:session|token)|no session)\b/i;

function parsed(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

export function isWebPage(text: string): boolean {
  // The text comes from the app, so it is walked once rather than matched with
  // a pattern that a long run of comments could make slow.
  let at = 0;
  for (;;) {
    while (at < text.length && text.charAt(at).trim() === "") {
      at += 1;
    }
    if (!text.startsWith("<!--", at)) {
      break;
    }
    const end = text.indexOf("-->", at + 4);
    if (end === -1) {
      return false;
    }
    at = end + 3;
  }
  return /^<(?:!doctype\s{1,20}html|html)\b/i.test(text.slice(at, at + 40));
}

/** True for a small answer that says no in words, whatever its status: {"error":"Unauthorized"} with a 200. */
function saysNo(body: unknown): boolean {
  if (typeof body === "string") {
    return body.length < 200 && REFUSAL.test(body);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return false;
  }
  const entries = Object.entries(body);
  return (
    entries.length <= 4 &&
    entries.some(([key, value]) => /^(?:error|message|detail|reason|code)$/i.test(key) && typeof value === "string" && REFUSAL.test(value)) &&
    entries.every(([, value]) => typeof value !== "object" || value === null || REFUSAL.test(JSON.stringify(value)))
  );
}

/** Up to eight field names, the ones about people first. */
function namedFields(names: readonly string[]): string {
  const sorted = [...names].sort((left, right) => Number(isPersonal(right)) - Number(isPersonal(left)));
  const shown = sorted.slice(0, 8).join(", ");
  return sorted.length > 8 ? `${shown} and ${sorted.length - 8} more` : shown;
}

/** Field names that usually hold something about a person, or a secret. */
export function isPersonal(field: string): boolean {
  return /(?:e_?mail|phone|mobile|address|postcode|zip|birth|dob|password|passwd|hash|token|secret|api_?key|session|iban|sort_?code|account|card|salary|price|amount|total|balance|national|passport|first_?name|last_?name|full_?name|surname|user_?id|owner)/i.test(
    field,
  );
}

const MOST_FIELDS = 300;
const DEEPEST = 8;
const FIELD_NAME = /^[A-Za-z_$][\w$-]{0,59}$/;

/** True for an object used as a list, such as {"ada": {...}, "tom": {...}}: its keys are data, not field names. */
function isKeyedList(entries: readonly [string, unknown][]): boolean {
  const shapes = new Set(
    entries.map(([, value]) =>
      typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value).sort().join("\n") : undefined,
    ),
  );
  return entries.length >= 3 && shapes.size === 1 && !shapes.has(undefined) && !shapes.has("");
}

/**
 * Every field in an answer, as dotted paths: "id", "owner.email". These are
 * saved and shown, so a key that looks like data and not like a name is
 * written as "*". Empty when there is nothing to name, or too much to compare.
 */
export function fieldPaths(body: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown, at: string, depth: number): void => {
    if (typeof value !== "object" || value === null || depth > DEEPEST || found.size > MOST_FIELDS) {
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, at, depth + 1));
      return;
    }
    const entries = Object.entries(value);
    const keyed = isKeyedList(entries);
    for (const [name, inner] of entries) {
      const plain = keyed || !FIELD_NAME.test(name) || /\d{4}/.test(name) ? "*" : name;
      const path = at === "" ? plain : `${at}.${plain}`;
      found.add(path);
      visit(inner, path, depth + 1);
    }
  };
  visit(body, "", 0);
  return found.size > MOST_FIELDS ? [] : [...found].sort();
}

/** An OpenAPI document describes an API. Its fields change with every new route, and none of them is anybody's data. */
const describesAnApi = (body: unknown): boolean =>
  typeof body === "object" && body !== null && ("openapi" in body || "swagger" in body) && "paths" in body;

function withFields(body: unknown): { fields?: string[] } {
  if (describesAnApi(body)) {
    return {};
  }
  const fields = fieldPaths(body);
  return fields.length === 0 ? {} : { fields };
}

/** What an answer that got through held, by shape. */
export function describeBody(text: string): string {
  const body = parsed(text);
  if (body === undefined) {
    return "answered with nothing in it";
  }
  if (typeof body === "string") {
    return "answered with text";
  }
  const shape = fingerprintOf(body);
  const fields = shape.fields ?? [];
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return "answered with an empty list";
    }
    return `answered with ${body.length} ${body.length === 1 ? "item" : "items"}${fields.length === 0 ? "" : `: ${namedFields(fields)}`}`;
  }
  // {"data":[...]} and the like: the list inside is what matters.
  if (typeof body === "object" && body !== null) {
    const lists = Object.entries(body).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
    const only = lists.length === 1 ? lists[0] : undefined;
    if (only !== undefined && only[1].length > 0) {
      const inside = fingerprintOf(only[1]).fields ?? [];
      return `answered with ${only[1].length} in ${only[0]}${inside.length === 0 ? "" : `: ${namedFields(inside)}`}`;
    }
  }
  return fields.length === 0 ? "answered" : `answered with ${namedFields(fields)}`;
}

function pathOf(location: string, from: string): string | undefined {
  try {
    const base = new URL(from, "http://app.invalid");
    return new URL(location, base).pathname;
  } catch {
    return undefined;
  }
}

/** Two spellings of one address: a trailing slash or a different case. */
export function samePage(left: string, right: string): boolean {
  const plain = (path: string): string => {
    let end = path.length;
    while (end > 0 && path.charAt(end - 1) === "/") {
      end -= 1;
    }
    return path.slice(0, end).toLowerCase();
  };
  return plain(left) === plain(right);
}

/** Reads one answer to a GET request sent with no session. */
export function readAnswer(path: string, answer: Answer): { state: AccessState; detail: string } {
  const { status, body } = answer;
  const askedForMadeUp = path.includes("*");
  if (status === 401 || status === 403) {
    return { state: "closed", detail: `refused (${status})` };
  }
  if (status >= 300 && status < 400) {
    const to = answer.location === undefined ? undefined : pathOf(answer.location, path);
    if (to === undefined) {
      return { state: "unclear", detail: `answered ${status} with nowhere to go` };
    }
    return samePage(to, path)
      ? { state: "unclear", detail: "sent back to itself" }
      : { state: "closed", detail: `sent to ${to}` };
  }
  if (status === 404 || status === 410) {
    return askedForMadeUp
      ? { state: "unclear", detail: `said a made-up id wasn't found (${status}), and never asked who was calling` }
      : { state: "unclear", detail: `not found (${status})` };
  }
  if (status === 405) {
    return { state: "unclear", detail: "doesn't answer GET (405)" };
  }
  if (status >= 400 && status < 500) {
    return { state: "unclear", detail: `wanted different input (${status})` };
  }
  if (status >= 500) {
    return { state: "unclear", detail: `broke (${status})` };
  }
  if (isWebPage(body)) {
    return /^\/api(?:\/|$)/i.test(path)
      ? { state: "unclear", detail: "answered with a web page, not data" }
      : { state: "page", detail: "the page opens" };
  }
  if (saysNo(parsed(body))) {
    return { state: "closed", detail: `refused, though with status ${status}` };
  }
  return { state: "open", detail: describeBody(body) };
}

/** A path whose name says that asking for it does something. */
export function soundsLikeAnAction(path: string): boolean {
  return path
    .split("/")
    .some((part) =>
      /^(?:delete|destroy|remove|reset|seed|migrate|purge|clear|cron|logout|log-out|signout|sign-out|unsubscribe|send|trigger|run|sync|revalidate)$/i.test(
        part,
      ),
    );
}

export interface AccessRoutes {
  /** Paths to ask for, with * for a variable part. */
  ask: string[];
  /** "METHOD /path" for what isn't asked, because asking would do something. */
  leave: string[];
}

/** Which of the app's routes can be asked for without changing anything. */
export function accessRoutes(model: AppModel, pages: readonly string[]): AccessRoutes {
  const ask = new Set<string>();
  const leave = new Set<string>();
  for (const route of model.api_routes) {
    for (const method of route.methods) {
      if (method !== "GET") {
        if (method !== "HEAD" && method !== "OPTIONS") {
          leave.add(`${method} ${route.path}`);
        }
      } else if (soundsLikeAnAction(route.path)) {
        leave.add(`GET ${route.path}`);
      } else {
        ask.add(route.path);
      }
    }
  }
  for (const page of pages) {
    (soundsLikeAnAction(page) ? leave : ask).add(soundsLikeAnAction(page) ? `GET ${page}` : page);
  }
  return { ask: [...ask].sort(), leave: [...leave].sort() };
}

async function askOnce(client: ScopedHttpClient, path: string): Promise<Answer> {
  const response = await client.request({
    method: "GET",
    path,
    headers: { Accept: "application/json, text/html;q=0.9, */*;q=0.8" },
  });
  return { status: response.status, location: response.headers["location"], body: response.body };
}

/** Asks for one path with no session, following a redirect only to another spelling of itself. */
async function askRoute(client: ScopedHttpClient, path: string): Promise<AccessEntry> {
  const way = `GET ${path}`;
  const real = path.replace(/\*/g, MADE_UP_ID);
  try {
    let answer = await askOnce(client, real);
    const to =
      answer.status >= 300 && answer.status < 400 && answer.location !== undefined
        ? pathOf(answer.location, real)
        : undefined;
    if (to !== undefined && to !== real && samePage(to, real)) {
      answer = await askOnce(client, to);
    }
    const read = readAnswer(path, answer);
    return { way, who: "a visitor", ...read, ...(read.state === "open" ? withFields(parsed(answer.body)) : {}) };
  } catch (error) {
    const why = error instanceof Error && /timeout|abort/i.test(error.message) ? "took too long" : "gave no answer";
    return { way, who: "a visitor", state: "unclear", detail: why };
  }
}

/** Asks for every path, a few at a time: a dev server builds each one as it is asked for. */
export async function askRoutes(
  client: ScopedHttpClient,
  paths: readonly string[],
  atOnce = 4,
): Promise<AccessEntry[]> {
  const entries: AccessEntry[] = [];
  const waiting = [...paths];
  const visitor = client.as("anon");
  await Promise.all(
    Array.from({ length: Math.max(1, atOnce) }, async () => {
      for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
        entries.push(await askRoute(visitor, path));
      }
    }),
  );
  return entries.sort((left, right) => left.way.localeCompare(right.way));
}

function readRows(
  answer: { status: number; body: unknown },
  value: string,
): Pick<AccessEntry, "state" | "detail" | "fields"> {
  if (answer.status === 401 || answer.status === 403) {
    return { state: "closed", detail: `refused (${answer.status})` };
  }
  if (answer.status >= 400) {
    return { state: "unclear", detail: `answered ${answer.status}` };
  }
  const got = markersIn(answer.body).includes(value) || JSON.stringify(answer.body ?? null).includes(value);
  if (!got) {
    return { state: "closed", detail: "gave none of the test rows" };
  }
  const first: unknown = Array.isArray(answer.body) ? answer.body[0] : answer.body;
  return {
    state: "open",
    detail: `gave a test user's row: ${namedFields(fingerprintOf(first).fields ?? [])}`,
    ...withFields(first),
  };
}

/**
 * For a Supabase app: asks the database for a test user's row, first with no
 * session and then as a different test user. The rows are ones the run made.
 */
export async function askTables(
  context: ProbeContext,
  seed: Pick<SeedResult, "rows" | "skipped">,
  tables: readonly string[],
): Promise<AccessEntry[]> {
  const entries: AccessEntry[] = [];
  const other = context.personas["vr_b"];
  for (const table of tables) {
    const way = `table ${table}`;
    const row = seed.rows.find((item) => item.table === table && item.persona === "vr_a");
    if (row === undefined) {
      const why = seed.skipped.find((item) => item.table === table)?.reason;
      const detail = why === undefined ? "no test row could be made" : `no test row could be made: ${why}`;
      entries.push({ way, who: "a visitor", state: "unclear", detail });
      entries.push({ way, who: "another user", state: "unclear", detail });
      continue;
    }
    const query = `select=*&${encodeURIComponent(row.column)}=eq.${encodeURIComponent(row.value)}&limit=5`;
    const name = table.replace(/^public\./, "");
    for (const [who, client] of [
      ["a visitor", context.anon],
      ["another user", other],
    ] as const) {
      if (client === undefined) {
        continue;
      }
      try {
        entries.push({ way, who, ...readRows(await client.rest(name, { query }), row.value) });
      } catch {
        entries.push({ way, who, state: "unclear", detail: "gave no answer" });
      }
    }
  }
  return entries;
}
