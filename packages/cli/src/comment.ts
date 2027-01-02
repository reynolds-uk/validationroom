import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseExplanation } from "@validationroom/mcp";
import { addedFields, fieldList, gathered, loadFields, loadMap, type SavedFields, type SavedMap } from "./access-map.js";
import { mapExit, type MapExit } from "./map-verdict.js";

// The comment the GitHub Action leaves on a pull request. It leads with what
// opened up in this pull request, then what was open already and nobody has
// agreed to, then what somebody newly marked as meant to be open, because those
// are what a reviewer has to agree to. Rules that broke come next, and the full report is folded away underneath. One comment
// is kept up to date for each pull request, found again by its first line.

type Write = (line: string) => void;

/** The first line, naming the app's folder, so two apps in one repository keep a comment each. */
export function commentMark(app = "."): string {
  return `<!-- validationroom ${app.replace(/[^\w./-]/g, "")} -->`;
}

/** GitHub refuses a comment longer than 65,536 characters. */
const MOST = 60_000;
const MOST_LISTED = 15;

interface Way {
  way: string;
  who: string;
  detail: string;
  before?: string;
}

/** What `map --check --json` prints. */
export interface MapResult {
  ran: boolean;
  reason?: string;
  opened?: Way[];
  open_unconfirmed?: Way[];
  gives_more?: { way: string; who: string; added: string[] }[];
  unclear?: Way[];
  closed?: number;
  open_on_purpose?: number;
  secrets?: { kind: string; file: string; line: number }[];
  /** The words for a coding agent, a line each. */
  fix?: string[];
  leave_out?: string[];
}

export interface CommentInput {
  /** The app's folder in the repository. "." for a repository that holds one app. */
  app?: string;
  map?: MapResult;
  /** The saved map on the branch this would merge into, and on this branch. */
  baseMap?: SavedMap;
  headMap?: SavedMap;
  /** The fields each has agreed may be given. */
  baseFields?: SavedFields;
  headFields?: SavedFields;
  receipt?: { summary?: Record<string, number>; results?: { rule: string; outcome: string; detail?: string; reason?: string }[] };
  report?: string;
}

/** Text from the app, made harmless in a comment: no markup, no links and no one mentioned. */
function plain(text: string, most = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return (flat.length > most ? `${flat.slice(0, most)}…` : flat)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/[\\`*_[\]|~#]/g, "\\$&")
    .replace(/@/g, "@\u200b")
    .replace(/:\/\//g, ":\u200b//");
}
const code = (text: string): string => `\`${text.replace(/`/g, "'").slice(0, 200)}\``;
const count = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
const who = (name: string): string => (name === "another user" ? "a different signed-in user" : "a stranger");

/** Ways the pull request itself marks as open when they weren't before. An agent can edit the file, so a person has to see it. */
export function newlyApproved(base: SavedMap | undefined, head: SavedMap | undefined): { way: string; who: string; before: string }[] {
  if (base === undefined || head === undefined) {
    return [];
  }
  return (Object.keys(head) as (keyof SavedMap)[]).flatMap((caller) =>
    Object.entries(head[caller]).flatMap(([way, state]) => {
      const before = base[caller][way];
      const opens = state === "open on purpose" ? before !== "open on purpose" : before === "closed" && state !== "closed";
      return opens ? [{ way, who: caller, before: before ?? "new" }] : [];
    }),
  );
}

/** Fields the pull request itself agrees to give, on something that was already open. */
export function newlyGiven(base: SavedFields | undefined, head: SavedFields | undefined): { way: string; who: string; added: string[] }[] {
  if (base === undefined || head === undefined) {
    return [];
  }
  return (Object.keys(head) as (keyof SavedFields)[]).flatMap((caller) =>
    Object.entries(head[caller]).flatMap(([way, names]) => {
      const added = addedFields(names, base[caller][way]);
      return added.length === 0 ? [] : [{ way, who: caller, added }];
    }),
  );
}

/** What opened up: closed before and open now, or new and open. */
function openedUp(map: MapResult | undefined): Way[] {
  return map?.ran !== true ? [] : [...(map.opened ?? []), ...(map.open_unconfirmed ?? []).filter((item) => item.before === undefined)];
}

/** On the saved map as open, and nobody has said it should be. Not this pull request's doing, and still open. */
function openAlready(map: MapResult | undefined): Way[] {
  return map?.ran !== true ? [] : (map.open_unconfirmed ?? []).filter((item) => item.before !== undefined && item.before !== NOT_ASKED);
}

/** Changes to a table whose map was made before those were tried, so nobody knows whose doing it is. */
const NOT_ASKED = "not asked";
function askedFirstNow(map: MapResult | undefined): Way[] {
  return map?.ran !== true ? [] : (map.open_unconfirmed ?? []).filter((item) => item.before === NOT_ASKED);
}

/** "`GET /api/notes` now answers a stranger with 1 item", or what they can do to a table. */
function saidOf(items: readonly Way[], now: boolean, end: (item: Way) => string = () => ""): string[] {
  return gathered(items).map((line) => {
    const first = line.items[0] as Way;
    const does =
      line.can === undefined
        ? ` ${now ? "now " : ""}answers ${who(line.who)} ${plain(first.detail).replace(/^answered /, "")}`
        : `: ${who(line.who)} can ${now ? "now " : ""}${line.can}`;
    return `- ${code(line.way)}${does}.${end(first)}`;
  });
}

function listed(lines: string[]): string[] {
  return lines.length <= MOST_LISTED ? lines : [...lines.slice(0, MOST_LISTED), `- and ${lines.length - MOST_LISTED} more`];
}

/** The comment, and what the check comes to: the same answer `map --check` gives. */
export function prComment(input: CommentInput): { text: string; exit: MapExit } {
  const { map, receipt } = input;
  const open = openedUp(map);
  const already = openAlready(map);
  const firstAsked = askedFirstNow(map);
  const secrets = map?.ran === true ? (map.secrets ?? []) : [];
  const approved = newlyApproved(input.baseMap, input.headMap);
  const given = newlyGiven(input.baseFields, input.headFields);
  const more = map?.ran === true ? (map.gives_more ?? []) : [];
  const unclear = map?.ran === true ? (map.unclear ?? []) : [];
  const broken = (receipt?.results ?? []).filter((result) => result.outcome === "proven_fail");
  const untested = (receipt?.results ?? []).filter((result) => result.outcome === "not_tested");

  const said = [
    ...(open.length === 0 ? [] : [`${count(open.length, "way in", "ways in")} opened up`]),
    ...(already.length === 0 ? [] : [`${count(already.length, "way in", "ways in")} already open that nobody has agreed to`]),
    ...(firstAsked.length === 0 ? [] : [`${count(firstAsked.length, "way", "ways")} to change a table that nobody has agreed to`]),
    ...(broken.length === 0 ? [] : [`${count(broken.length, "rule", "rules")} broke`]),
    ...(secrets.length === 0 ? [] : [`${count(secrets.length, "secret key", "secret keys")} where a stranger could read ${secrets.length === 1 ? "it" : "them"}`]),
  ];
  const nothingRan = map?.ran !== true && receipt === undefined;
  // What couldn't be checked goes in the title too, so a clean result never reads as more than it is.
  const unsure = [
    ...(unclear.length === 0 ? [] : [`${count(unclear.length, "way in", "ways in")} unclear`]),
    ...(untested.length === 0 ? [] : [`${count(untested.length, "rule", "rules")} not tested`]),
    ...(map === undefined || map.ran ? [] : ["the access map wasn't checked"]),
  ];
  const wider = more.length === 0 ? [] : [`${count(more.length, "open route gives", "open routes give")} more than before`];
  const clean = map?.ran !== true ? "no rule broke" : unclear.length > 0 ? "no new way in found" : "nothing opened up";
  const title = nothingRan
    ? "nothing was tested"
    : [...(said.length + wider.length > 0 ? [...said, ...wider] : [clean]), ...unsure].join(", ");

  const name = input.app === undefined || input.app === "." ? "" : `, ${plain(input.app)}`;
  const lines: string[] = [commentMark(input.app), `### ValidationRoom${name}: ${title}`, ""];
  if (map !== undefined && !map.ran) {
    lines.push(
      `**The access map couldn't be checked, so this check fails.** ${plain(map.reason ?? "It didn't run.", 400)}`,
      "",
      "A way in may have opened up without being seen. Put that right and run the job again.",
      "",
    );
  }
  if (open.length > 0) {
    lines.push(
      ...listed(saidOf(open, true, (item) => (item.before === "closed" ? " It was closed before." : " It is new."))),
      "",
      open.length === 1
        ? "Close it. If it's meant to be open, run `npx validationroom map`, tick it and commit `validationroom.map.json`."
        : "Close them. If any are meant to be open, run `npx validationroom map`, tick those and commit `validationroom.map.json`.",
      "",
    );
  }
  if (already.length > 0) {
    lines.push(
      "**Open since before this pull request, and nobody has agreed to it**",
      "",
      ...listed(saidOf(already, false)),
      "",
      "Run `npx validationroom map`, tick what is meant to be open and commit `validationroom.map.json`. Close the rest. The check fails until then.",
      "",
    );
  }
  if (firstAsked.length > 0) {
    lines.push(
      "**Tables people can change, asked about for the first time**",
      "",
      ...listed(saidOf(firstAsked, false)),
      "",
      "The saved map was made before ValidationRoom tried this, so it may have been open for a while. Run `npx validationroom map`, tick what is meant to be open and commit `validationroom.map.json`. Close the rest. The check fails until then.",
      "",
    );
  }
  if (more.length > 0) {
    lines.push(
      "**Open on purpose, and giving more than was agreed**",
      "",
      ...listed(more.map((item) => `- ${code(item.way)} now also gives ${who(item.who)} ${plain(fieldList(item.added))}.`)),
      "",
      "If that's right, run `npx validationroom map`, tick it and commit `validationroom.map.json`. This doesn't fail the check.",
      "",
    );
  }
  if (secrets.length > 0) {
    lines.push(...listed(secrets.map((item) => `- ${plain(item.kind)} at ${code(`${item.file}:${item.line}`)}`)), "");
  }
  if (approved.length + given.length > 0) {
    lines.push(
      `**Marked as meant to be open in this pull request.** Check you agree:`,
      "",
      ...listed([
        ...approved.map((item) => `- ${code(item.way)}, for ${who(item.who)} (${item.before === "new" ? "new" : `${item.before} before`})`),
        ...given.map((item) => `- ${code(item.way)}, which was open already, may now also give ${who(item.who)} ${plain(fieldList(item.added))}`),
      ]),
      "",
    );
  }
  if (broken.length > 0) {
    lines.push("**Rules that broke**", "", ...listed(broken.map((result) => `- ${code(result.rule)} ${plain(result.detail ?? "", 400).replace(/\banon\b/g, "a stranger")}`)), "");
  }
  const fixes = [
    ...(open.length + already.length + firstAsked.length > 0 && map?.fix !== undefined && map.fix.length > 0 ? [map.fix.join("\n")] : []),
    ...(more.length > 0 && map?.leave_out !== undefined && map.leave_out.length > 0 ? [map.leave_out.join("\n")] : []),
    ...(broken.length > 0 ? (parseExplanation(input.report ?? "")?.fixes ?? []).map((fix) => fix.prompt) : []),
  ];
  if (fixes.length > 0) {
    lines.push(
      "<details><summary>What to tell your coding agent</summary>",
      "",
      ...fixes.slice(0, MOST_LISTED).flatMap((fix) => ["```text", fix.replace(/```/g, "'''").slice(0, 3000), "```", ""]),
      "</details>",
      "",
    );
  }
  const facts = [
    ...(map?.ran === true
      ? [
          `Access map: ${map.closed ?? 0} closed, ${map.open_on_purpose ?? 0} open on purpose` +
            `${(map.unclear ?? []).length === 0 ? "" : `, ${(map.unclear ?? []).length} couldn't be told either way`}.`,
        ]
      : []),
    ...(receipt?.summary === undefined
      ? []
      : [
          `Rules: ${receipt.summary["proven_fail"] ?? 0} broke, ${receipt.summary["not_reproduced"] ?? 0} held, ${receipt.summary["not_tested"] ?? 0} not tested.`,
        ]),
  ];
  lines.push(...facts.flatMap((fact) => [fact, ""]));
  // Something the map had an answer for and this run didn't: said in the open, because it may be hiding a change.
  const lost = unclear.filter((item) => item.before === "closed" || item.before === "open" || item.before === "open on purpose");
  if (lost.length > 0) {
    lines.push(
      "**On the map, and couldn't be checked this time**",
      "",
      ...listed(lost.map((item) => `- ${code(item.way)}, ${item.before} on the map: ${plain(item.detail)}`)),
      "",
    );
  }
  const neverClear = unclear.filter((item) => !lost.includes(item));
  if (neverClear.length > 0) {
    lines.push(
      "<details><summary>Ways in that gave no clear answer</summary>",
      "",
      ...listed(neverClear.map((item) => `- ${code(item.way)}: ${plain(item.detail)}`)),
      "",
      "</details>",
      "",
    );
  }
  if (untested.length > 0) {
    lines.push(
      "<details><summary>What wasn't tested, and why</summary>",
      "",
      ...listed(untested.map((result) => `- ${code(result.rule)} ${plain(result.reason ?? "", 400)}`)),
      "",
      "</details>",
      "",
    );
  }
  lines.push(
    nothingRan
      ? "The job's log says more."
      : "Access was tested on a copy of the app in this job. Secret keys are looked for in its code and its scripts. The full report is in the job's files.",
  );

  const text = lines.join("\n");
  return {
    text: `${text.length > MOST ? `${text.slice(0, MOST)}\n\nThe rest is in the job's files.` : text}\n`,
    exit: map === undefined ? 0 : mapExit(map),
  };
}

function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(`--${name}`);
  return at === -1 ? undefined : argv[at + 1];
}

function readJson<T>(path: string | undefined): T | undefined {
  if (path === undefined || !existsSync(path)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

/** No file means there was no saved map to check. A file that can't be read means the check didn't work. */
function mapResultAt(path: string | undefined): MapResult | undefined {
  if (path === undefined || !existsSync(path)) {
    return undefined;
  }
  const result = readJson<MapResult>(path);
  return typeof result?.ran === "boolean" ? result : { ran: false, reason: "Its answer couldn't be read." };
}

function mapAt(path: string | undefined): SavedMap | undefined {
  try {
    return path === undefined ? undefined : loadMap(path);
  } catch {
    return undefined;
  }
}

function fieldsAt(path: string | undefined): SavedFields | undefined {
  try {
    return path === undefined || !existsSync(path) ? undefined : loadFields(path);
  } catch {
    return undefined;
  }
}

/**
 * `validationroom comment`: writes the pull request comment from what the job
 * left behind. It exits as `map --check` does: 1 when something is open that
 * nobody has agreed to, 2 when the map couldn't be checked.
 */
export function runComment(argv: string[], write: Write): number {
  const out = resolve(flag(argv, "out") ?? ".validationroom");
  const mapFile = flag(argv, "map-file");
  const report = join(out, "report.md");
  const map = mapResultAt(flag(argv, "map"));
  const { text, exit } = prComment({
    app: flag(argv, "app") ?? ".",
    ...(map === undefined ? {} : { map }),
    ...pick("baseMap", mapAt(flag(argv, "base-map"))),
    ...pick("headMap", mapAt(mapFile)),
    ...pick("baseFields", fieldsAt(flag(argv, "base-map"))),
    ...pick("headFields", fieldsAt(mapFile)),
    ...pick("receipt", readJson<NonNullable<CommentInput["receipt"]>>(join(out, "receipt.json"))),
    ...(existsSync(report) ? { report: readFileSync(report, "utf-8") } : {}),
  });
  const path = join(out, "comment.md");
  writeFileSync(path, text, "utf-8");
  write(`Wrote ${path}`);
  return exit;
}

function pick<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
}
