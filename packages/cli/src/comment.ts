import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseExplanation } from "@validationroom/mcp";
import { loadMap, type SavedMap } from "./access-map.js";

// The comment the GitHub Action leaves on a pull request. It leads with what
// opened up in this pull request and with what somebody newly marked as meant
// to be open, because those are what a reviewer has to agree to. Rules that
// broke come next, and the full report is folded away underneath. One comment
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
  unclear?: Way[];
  closed?: number;
  open_on_purpose?: number;
  secrets?: { kind: string; file: string; line: number }[];
  /** The words for a coding agent, a line each. */
  fix?: string[];
}

export interface CommentInput {
  /** The app's folder in the repository. "." for a repository that holds one app. */
  app?: string;
  map?: MapResult;
  /** The saved map on the branch this would merge into, and on this branch. */
  baseMap?: SavedMap;
  headMap?: SavedMap;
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

/** What nobody has agreed to: closed before and open now, or new and open. */
function needsSomeone(map: MapResult | undefined): Way[] {
  return map?.ran !== true ? [] : [...(map.opened ?? []), ...(map.open_unconfirmed ?? []).filter((item) => item.before === undefined)];
}

function listed(lines: string[]): string[] {
  return lines.length <= MOST_LISTED ? lines : [...lines.slice(0, MOST_LISTED), `- and ${lines.length - MOST_LISTED} more`];
}

export function prComment(input: CommentInput): { text: string; failed: boolean } {
  const { map, receipt } = input;
  const open = needsSomeone(map);
  const secrets = map?.ran === true ? (map.secrets ?? []) : [];
  const approved = newlyApproved(input.baseMap, input.headMap);
  const broken = (receipt?.results ?? []).filter((result) => result.outcome === "proven_fail");
  const untested = (receipt?.results ?? []).filter((result) => result.outcome === "not_tested");

  const said = [
    ...(open.length === 0 ? [] : [`${count(open.length, "way in", "ways in")} opened up`]),
    ...(broken.length === 0 ? [] : [`${count(broken.length, "rule", "rules")} broke`]),
    ...(secrets.length === 0 ? [] : [`${count(secrets.length, "secret key", "secret keys")} where a stranger could read ${secrets.length === 1 ? "it" : "them"}`]),
  ];
  const nothingRan = map?.ran !== true && receipt === undefined;
  const title =
    said.length > 0
      ? said.join(", ")
      : nothingRan
        ? "nothing was tested"
        : map?.ran === true
          ? "nothing opened up"
          : "no rule broke";

  const name = input.app === undefined || input.app === "." ? "" : `, ${plain(input.app)}`;
  const lines: string[] = [commentMark(input.app), `### ValidationRoom${name}: ${title}`, ""];
  if (open.length > 0) {
    lines.push(
      ...listed(
        open.map((item) => {
          const was = item.before === "closed" ? "It was closed before." : "It is new.";
          return `- ${code(item.way)} now answers ${who(item.who)} ${plain(item.detail).replace(/^answered /, "")}. ${was}`;
        }),
      ),
      "",
      open.length === 1
        ? "Close it. If it's meant to be open, run `npx validationroom map`, tick it and commit `validationroom.map.json`."
        : "Close them. If any are meant to be open, run `npx validationroom map`, tick those and commit `validationroom.map.json`.",
      "",
    );
  }
  if (secrets.length > 0) {
    lines.push(...listed(secrets.map((item) => `- ${plain(item.kind)} at ${code(`${item.file}:${item.line}`)}`)), "");
  }
  if (approved.length > 0) {
    lines.push(
      `**Marked as meant to be open in this pull request.** Check you agree:`,
      "",
      ...listed(approved.map((item) => `- ${code(item.way)}, for ${who(item.who)} (${item.before === "new" ? "new" : `${item.before} before`})`)),
      "",
    );
  }
  if (broken.length > 0) {
    lines.push("**Rules that broke**", "", ...listed(broken.map((result) => `- ${code(result.rule)} ${plain(result.detail ?? "", 400).replace(/\banon\b/g, "a stranger")}`)), "");
  }
  const fixes = [
    ...(open.length > 0 && map?.fix !== undefined && map.fix.length > 0 ? [map.fix.join("\n")] : []),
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
      : map === undefined
        ? []
        : [`The access map wasn't checked: ${plain(map.reason ?? "it didn't run", 400)}`]),
    ...(receipt?.summary === undefined
      ? []
      : [
          `Rules: ${receipt.summary["proven_fail"] ?? 0} broke, ${receipt.summary["not_reproduced"] ?? 0} held, ${receipt.summary["not_tested"] ?? 0} not tested.`,
        ]),
  ];
  lines.push(...facts.flatMap((fact) => [fact, ""]));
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
  lines.push("Every result comes from a real request to a copy of the app in this job. The full report is in the job's files.");

  const text = lines.join("\n");
  return {
    text: `${text.length > MOST ? `${text.slice(0, MOST)}\n\nThe rest is in the job's files.` : text}\n`,
    failed: open.length > 0 || secrets.length > 0,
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

function mapAt(path: string | undefined): SavedMap | undefined {
  try {
    return path === undefined ? undefined : loadMap(path);
  } catch {
    return undefined;
  }
}

/**
 * `validationroom comment`: writes the pull request comment from what the job
 * left behind. Exit code 1 means the map shows something nobody has agreed to.
 */
export function runComment(argv: string[], write: Write): number {
  const out = resolve(flag(argv, "out") ?? ".validationroom");
  const mapFile = flag(argv, "map-file");
  const report = join(out, "report.md");
  const map = readJson<MapResult>(flag(argv, "map"));
  const { text, failed } = prComment({
    app: flag(argv, "app") ?? ".",
    ...(map === undefined ? {} : { map }),
    ...pick("baseMap", mapAt(flag(argv, "base-map"))),
    ...pick("headMap", mapAt(mapFile)),
    ...pick("receipt", readJson<NonNullable<CommentInput["receipt"]>>(join(out, "receipt.json"))),
    ...(existsSync(report) ? { report: readFileSync(report, "utf-8") } : {}),
  });
  const path = join(out, "comment.md");
  writeFileSync(path, text, "utf-8");
  write(`Wrote ${path}`);
  return failed ? 1 : 0;
}

function pick<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
}
