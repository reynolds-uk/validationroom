import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readTextFile, routeKey, type AppModel, type Contract, type Rule } from "@validationroom/core";
import { coverage } from "./results.js";
import { SYMBOLS, type Style } from "./style.js";

// The ways into an app's data, and which of them this contract tests. A count
// of tables with a rule says nothing about a view, a callable function or a
// server action, so each kind is listed, including the kinds ValidationRoom
// can't test yet.

export interface WayIn {
  kind: string;
  /** Everything of this kind that was found. */
  found: string[];
  /** Those a rule in the contract tests. */
  tested: string[];
  /** False for kinds ValidationRoom has no check for yet. */
  testable: boolean;
  /** How to test what has no rule, for kinds init doesn't draft rules for. */
  hint?: string;
  /** Said instead of counts, for a kind with nothing to count. */
  note?: string;
  /** Routes the owner listed as public. They are meant to answer anyone, so they are in neither list. */
  open?: number;
}

const DYNAMIC = /^(\[.*\]|:.*|\{.*\}|\$.*|\*)$/;

function segments(path: string): string[] {
  return path
    .split("?")[0]
    ?.split("/")
    .filter((part) => part.length > 0)
    .map((part) => (DYNAMIC.test(part) ? "*" : part)) ?? [];
}

/** Whether a rule's "METHOD /path" (with * for any part) covers a discovered route. */
export function routeCovered(ruleRoute: string, method: string, path: string): boolean {
  const [ruleMethod = "", rulePath = ""] = ruleRoute.trim().split(/\s+/);
  if (ruleMethod.toUpperCase() !== method.toUpperCase() || rulePath.startsWith("supabase:")) {
    return false;
  }
  const wanted = segments(rulePath);
  const actual = segments(path);
  if (wanted.length > actual.length) {
    return false;
  }
  const trailingStar = wanted[wanted.length - 1] === "*";
  if (wanted.length < actual.length && !trailingStar) {
    return false;
  }
  return wanted.every((part, index) => part === "*" || actual[index] === "*" || part === actual[index]);
}

function requests(rule: Rule): string[] {
  if (
    rule.type === "route_auth" ||
    rule.type === "webhook_signature" ||
    rule.type === "route_isolation" ||
    rule.type === "private_content"
  ) {
    return [...rule.routes];
  }
  if (rule.type === "check") {
    return [rule.request];
  }
  if (rule.type === "journey") {
    return rule.steps.map((step) => step.request);
  }
  if (rule.type === "ownership") {
    // {id} is written * in the list of routes.
    return [rule.create, rule.read, rule.change, rule.delete]
      .filter((request): request is string => request !== undefined)
      .map((request) => request.split("{id}").join("*"));
  }
  return [];
}

const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const SKIP = new Set(["node_modules", ".git", ".next", ".output", "dist", "build", "out", "coverage", ".validationroom", ".vercel"]);
/** One comment, or the space between two. */
const COMMENT = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\//y;

/** Whether "use server" is the first thing in a file, after any comments. */
export function startsWithUseServer(source: string): boolean {
  let at = 0;
  for (;;) {
    COMMENT.lastIndex = at;
    if (!COMMENT.test(source)) {
      return /^(["'])use server\1/.test(source.slice(at, at + 12));
    }
    at = COMMENT.lastIndex;
  }
}

/** Source files that start with "use server": Next.js server actions. */
export function serverActionFiles(root: string): string[] {
  const hits: string[] = [];
  const pending = [root];
  let seen = 0;
  while (pending.length > 0 && seen < 4000) {
    const dir = pending.pop() ?? root;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(dir, name);
      try {
        if (statSync(path).isDirectory()) {
          if (!SKIP.has(name)) {
            pending.push(path);
          }
          continue;
        }
        const source = CODE_FILE.test(name) ? readTextFile(path, 400_000) : undefined;
        if (source !== undefined) {
          seen += 1;
          if (startsWithUseServer(source)) {
            hits.push(path.slice(root.length + 1));
          }
        }
      } catch {
        // An unreadable file is left out.
      }
    }
  }
  return hits.sort();
}

function edgeFunctions(root: string): string[] {
  const dir = join(root, "supabase", "functions");
  if (!existsSync(dir)) {
    return [];
  }
  try {
    return readdirSync(dir)
      .filter((name) => !name.startsWith("_") && !name.startsWith("."))
      .filter((name) => statSync(join(dir, name)).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

export function surface(
  contract: Contract,
  model: AppModel,
  root: string,
  /** True for an app with no Supabase project: its data is reached through the app only. */
  appOnly = false,
): WayIn[] {
  const covered = coverage(contract, model);
  const views = new Set(covered.views ?? []);
  const isCovered = new Set(covered.covered);
  const all = contract.rules.flatMap(requests);

  const tables = covered.tables.filter((name) => !views.has(name));
  const functions = (model.functions ?? []).map((fn) => fn.name);
  const buckets = model.storage_buckets.map((bucket) => bucket.id);
  const testedBuckets = new Set(
    contract.rules.flatMap((rule) => (rule.type === "storage_private" ? [rule.bucket] : [])),
  );
  const edge = edgeFunctions(root);
  // A route the owner listed as public is meant to answer anyone, so it is
  // not a way in that lacks a rule. It is counted apart and left out of the gaps.
  const listedPublic = new Set((contract.routes?.public ?? []).map(routeKey));
  const everyRoute = model.api_routes.flatMap((route) =>
    route.methods.map((method) => ({ method, path: route.path, label: `${method} ${route.path}` })),
  );
  const routes = everyRoute.filter((route) => !listedPublic.has(routeKey(route.label)));
  const openRoutes = everyRoute.length - routes.length;

  const ways: WayIn[] = [
    { kind: "Tables", found: tables, tested: tables.filter((name) => isCovered.has(name)), testable: true },
    {
      kind: "Views",
      found: [...views],
      tested: [...views].filter((name) => isCovered.has(name)),
      testable: true,
    },
    {
      kind: "Database functions",
      found: functions,
      tested: functions.filter((name) => all.some((request) => request.includes(`/rest/v1/rpc/${name}`))),
      // init doesn't draft these: calling a function runs its code, which can
      // change rows the run didn't make. The owner chooses which to call.
      testable: true,
      hint: "a check rule can call one (POST supabase:/rest/v1/rpc/<name>)",
    },
    {
      kind: "Storage buckets",
      found: buckets,
      tested: buckets.filter((id) => testedBuckets.has(id)),
      testable: true,
    },
    {
      kind: "API routes",
      found: routes.map((route) => route.label),
      tested: routes
        .filter((route) => all.some((request) => routeCovered(request, route.method, route.path)))
        .map((route) => route.label),
      testable: true,
      ...(openRoutes === 0 ? {} : { open: openRoutes }),
    },
    {
      kind: "Server functions",
      found: (model.server_functions ?? []).map((fn) => fn.name),
      tested: (model.server_functions ?? [])
        .map((fn) => fn.name)
        .filter((name) => all.some((request) => request.trim().endsWith(` serverfn:${name}`))),
      // init doesn't draft these either: calling one runs its code.
      testable: true,
      hint: "a check rule can call one while the app's dev server is running (GET serverfn:<name> as anon)",
    },
    { kind: "Server actions", found: serverActionFiles(root), tested: [], testable: false },
    {
      kind: "Edge functions",
      found: edge,
      tested: [],
      testable: false,
    },
  ];
  const shown = ways.filter((way) => way.found.length > 0 || (way.open ?? 0) > 0);
  return appOnly
    ? [
        { kind: "Tables", found: [], tested: [], testable: false, note: "reached through the app only" },
        ...shown,
      ]
    : shown;
}

/** One part of the app that no rule covers, and why that matters. */
export interface Uncovered {
  kind: string;
  name: string;
  why: string;
  /** False when ValidationRoom has no check for this kind yet. */
  testable: boolean;
}

const WHY: Record<string, string> = {
  Tables: "No rule says who may read or change this table, so nothing was tried against it.",
  Views: "No rule covers this view, so nobody asked it for rows. A view can hand out rows its tables keep private.",
  "Database functions": "The API can call this function and no check calls it, so what it gives an outsider is unknown.",
  "Storage buckets": "No rule says this bucket is private, so nobody tried to read another user's files in it.",
  "API routes": "No rule covers this route, so nobody tried it signed out or as another user.",
  "Server functions": "The browser can call this function and no check calls it, so whether it refuses a stranger is unknown.",
  "Server actions": "The browser can call the actions in this file. ValidationRoom doesn't test server actions yet.",
  "Edge functions": "Anyone with the app's address can call this function. ValidationRoom doesn't test edge functions yet.",
};

/** Every part of the app that was found and that no rule covers. */
export function uncovered(ways: WayIn[]): Uncovered[] {
  return ways.flatMap((way) =>
    way.found
      .filter((name) => !way.tested.includes(name))
      .map((name) => ({
        kind: way.kind,
        name,
        why: WHY[way.kind] ?? "No rule covers this, so nothing was tried against it.",
        testable: way.testable,
      })),
  );
}

function some(names: string[]): string {
  return names.length <= 4 ? names.join(", ") : `${names.slice(0, 4).join(", ")} and ${names.length - 4} more`;
}

/** One line per way in: what was found and how much of it a rule tests. */
export function surfaceLines(ways: WayIn[]): { mark: "pass" | "warn" | "skip"; kind: string; text: string }[] {
  return ways.map((way) => {
    if (way.note !== undefined) {
      return { mark: "skip", kind: way.kind, text: way.note };
    }
    const untested = way.found.filter((name) => !way.tested.includes(name));
    const open =
      way.open === undefined ? "" : `; ${way.open} listed as public, so ${way.open === 1 ? "it isn't" : "they aren't"} tested`;
    if (untested.length === 0) {
      return {
        mark: "pass",
        kind: way.kind,
        text: `${way.tested.length} of ${way.found.length} have a rule${open}`,
      };
    }
    if (!way.testable && way.tested.length === 0) {
      return {
        mark: "skip",
        kind: way.kind,
        text: `${way.found.length} found; ValidationRoom doesn't test these yet: ${some(untested)}`,
      };
    }
    return {
      mark: "warn",
      kind: way.kind,
      text:
        `${way.tested.length} of ${way.found.length} have a rule; none for ${some(untested)}${open}` +
        (way.hint === undefined ? "" : `. To test: ${way.hint}`),
    };
  });
}

export function renderSurface(ways: WayIn[], style: Style): string[] {
  if (ways.length === 0) {
    return [];
  }
  const rows = surfaceLines(ways);
  const width = Math.max(...rows.map((row) => row.kind.length));
  const lines = [style.bold("  Ways into your data")];
  for (const row of rows) {
    const mark =
      row.mark === "pass"
        ? style.green(SYMBOLS.pass)
        : row.mark === "warn"
          ? style.amber(SYMBOLS.warn)
          : style.grey(SYMBOLS.skip);
    lines.push(`  ${mark} ${row.kind.padEnd(width)}  ${row.mark === "pass" ? style.dim(row.text) : row.text}`);
  }
  const gaps = uncovered(ways);
  if (gaps.length > 0) {
    lines.push(
      `  ${style.amber(SYMBOLS.warn)} ${
        gaps.length === 1 ? "1 part of the app has" : `${gaps.length} parts of the app have`
      } no rule, so nothing was tried against ${gaps.length === 1 ? "it" : "them"}. The report lists each one.`,
    );
  }
  return lines;
}

/** The same list for the report. */
export function surfaceMarkdown(ways: WayIn[]): string {
  if (ways.length === 0) {
    return "";
  }
  const lines = [
    "## Ways into the data",
    "",
    "Every way into this app's data that ValidationRoom found, and how much of each a rule in the contract tests. A way in with no rule wasn't tested, whatever the results above say.",
    "",
    "| Way in | Found | With a rule | Not tested |",
    "| --- | --- | --- | --- |",
  ];
  for (const way of ways) {
    if (way.note !== undefined) {
      lines.push(`| ${way.kind} | 0 | 0 | ${way.note} |`);
      continue;
    }
    const untested = way.found.filter((name) => !way.tested.includes(name));
    const note =
      untested.length === 0
        ? ""
        : (way.testable ? "" : "ValidationRoom doesn't test these yet: ") +
          untested.join(", ").replace(/[\\|]/g, "\\$&") +
          (way.hint === undefined ? "" : `. To test: ${way.hint}`);
    const open = way.open === undefined ? "" : `${way.open} listed as public, so not tested`;
    const said = [note, open].filter((part) => part.length > 0).join(". ");
    lines.push(`| ${way.kind} | ${way.found.length} | ${way.tested.length} | ${said} |`);
  }
  const gaps = uncovered(ways);
  if (gaps.length > 0) {
    lines.push(
      "",
      "## No rule covers",
      "",
      "Each part of the app below was found and has no rule. These are notes, not failures: nothing was tried, so nothing is known either way.",
      "",
    );
    for (const gap of gaps) {
      const kind = gap.kind.endsWith("s") ? gap.kind.slice(0, -1) : gap.kind;
      const fix = gap.testable
        ? (ways.find((way) => way.kind === gap.kind)?.hint ?? "add a rule for it to validationroom.yaml, or run `npx validationroom init` again to have one drafted")
        : undefined;
      lines.push(`- ${kind} \`${gap.name}\`. ${gap.why}${fix === undefined ? "" : ` To test: ${fix}.`}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
