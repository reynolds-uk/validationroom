import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { readTextFile } from "../read-text.js";
import type { ApiRoute } from "../types/app-model.js";
import { declaredRoutes } from "./routers.js";

// Apps that are not Next.js or TanStack Start often serve their routes from a
// small Node server: Express, Fastify, Hono, Koa's router, or Node's own http
// module. This reads the calls that declare a route by pattern:
//   app.get("/api/notes", ...)      router.post("/login", ...)
//   if (req.method === "GET" && url.pathname === "/api/notes") ...
//   const job = path.match(/^\/api\/jobs\/([^/]+)$/); if (job && method === "GET") ...
// Routers kept in files of their own are followed to where they are mounted
// (routers.ts). It is a hint list, not a claim of completeness: a route or a
// prefix built at run time is missed.
// Every route found this way is marked `confidence: "pattern"`. No source is
// executed.

type Method = ApiRoute["methods"][number];

const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage", "public", "static", "test", "tests", "__tests__", "e2e", "fixtures", "mocks", "__mocks__"]);
/** Where a small server usually lives. Its paths compared by hand are only read here. */
const SERVER_FOLDERS = ["src", "server", "api", "backend"];
/** Where its routers may be too. */
const OTHER_FOLDERS = ["app", "lib", "routes", "routers", "controllers", "modules"];
/** Other apps and packages, and code that isn't the app, when the whole folder has to be read. */
const NOT_THIS_APP = new Set(["apps", "packages", "examples", "docs", "scripts", "supabase"]);
const MAX_FILES = 4000;
const MAX_BYTES = 400_000;
const ALL_METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
// The quote of each string is captured so the same quote closes it. A pattern
// built from two of these needs the group numbers of its own parts.
const methodTest = (group: number): string =>
  String.raw`(?:req(?:uest)?\.method|method)\s*===?\s*(["'])(GET|POST|PUT|PATCH|DELETE)` + `\\${group}`;
const pathTest = (group: number): string =>
  String.raw`(?:(?<![\w$.])[\w$.]*pathname|req(?:uest)?\.url|url|path)\s*===?\s*(["'])(\/[^"'\s]*)` + `\\${group}`;
// Group numbers: the first test's quote and value are 1 and 2, the second's 3 and 4.
const METHOD_THEN_PATH = new RegExp(`${methodTest(1)}\\s*&&\\s*${pathTest(3)}`, "g");
const PATH_THEN_METHOD = new RegExp(`${pathTest(1)}\\s*&&\\s*${methodTest(3)}`, "g");
const PATH_ONLY = new RegExp(pathTest(1), "g");

const PATTERN = /^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/;
/** Whether a slash after this code begins a regular expression, and isn't a division or a closing tag. */
const startsPattern = (before: string): boolean => /(?:[(,=:[!&|?;{]|=>|\breturn)\s*$/.test(before);

/**
 * The source with comments and run-time template strings blanked, keeping
 * every other character where it was. Comments hold examples, and a template
 * string with `${...}` or line breaks is usually page text or a message, so
 * neither is code that declares a route.
 */
export function codeOnly(source: string): string {
  let out = "";
  let i = 0;
  const blank = (text: string): string => text.replace(/[^\n]/g, " ");
  while (i < source.length) {
    const char = source[i] as string;
    const next = source[i + 1];
    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (char === '"' || char === "'") {
      let j = i + 1;
      while (j < source.length && source[j] !== char && source[j] !== "\n") {
        j += source[j] === "\\" ? 2 : 1;
      }
      out += source.slice(i, j + 1);
      i = j + 1;
    } else if (char === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== "`") {
        j += source[j] === "\\" ? 2 : 1;
      }
      const whole = source.slice(i, j + 1);
      out += whole.includes("${") || whole.includes("\n") ? blank(whole) : whole;
      i = j + 1;
    } else if (char === "/" && startsPattern(source.slice(Math.max(0, i - 40), i))) {
      // A regular expression can hold a quote, which would be taken for the start of a string.
      const pattern = PATTERN.exec(source.slice(i, i + 300))?.[0] ?? char;
      out += pattern;
      i += pattern.length;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}

/** `:id` and `*` segments become `*`, matching the contract convention. */
function contractPath(path: string): string {
  const clean = path.split("?")[0] ?? path;
  const withParams = clean
    .split("/")
    .map((segment) => (segment.startsWith(":") ? "*" : segment))
    .join("/");
  return withParams.length > 1 ? withParams.replace(/\/+$/, "") : withParams;
}

// A path matched by a regular expression, the usual way a small server reads
// an id out of the address:
//   const job = path.match(/^\\/api\\/jobs\\/([^/]+)$/);
//   if (job && method === "GET") ...
// Only a pattern that is plainly a path is read: fixed segments, a group for
// one segment (an id), and an optional last group of fixed endings such as
// (\\/undo|\\/history)?. Anything else is left alone, not guessed at.
const PATH_MATCH = new RegExp(
  String.raw`(?:(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*)?(?:(?<![\w$.])[\w$.]*pathname|req(?:uest)?\.url|url|path)\s*\.match\(\s*\/\^((?:\\.|\[[^\]]*\]|[^\/\n\\\[])+?)\$?\/[a-z]*\s*\)`,
  "g",
);
const ONE_SEGMENT = /\((?:\?:)?(?:\[\^\/\]\+|\[\^\/\]\*|\\d\+|\\w\+|\[[^\]]+\]\+)\)|\[\^\/\]\+|\\d\+|\\w\+/g;
const ENDINGS = /\(((?:\\\/[\w-]+)(?:\|\\\/[\w-]+)*)\)\?$/;
const escapeForRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A regular expression body as a contract path, or undefined when it isn't plainly a path. */
function pathFromPattern(body: string): string | undefined {
  const path = body.replace(ONE_SEGMENT, "*").replace(/\\\//g, "/").replace(/\\([.-])/g, "$1");
  return /^\/[\w\-./*]*$/.test(path) ? path : undefined;
}

const ANY_METHOD_TEST =
  /(?:(?:req(?:uest)?\.)?\bmethod\s*===?|\bcase)\s*["'](GET|POST|PUT|PATCH|DELETE)["']/g;
const MOST_OF_A_BLOCK = 20_000;

/**
 * The code a path test governs: the rest of its condition, and the block or
 * statement after it. `from` is just past the test, inside the `if (`.
 */
function governedBy(code: string, from: number): string {
  const last = Math.min(code.length, from + MOST_OF_A_BLOCK);
  let i = from;
  for (let depth = 0; i < last; i += 1) {
    const char = code[i];
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth < 0) {
        break;
      }
    } else if (depth === 0 && (char === ";" || char === "{" || char === "}")) {
      // Not inside an `if (`: the test is part of some other expression.
      return code.slice(from, i);
    }
  }
  i += 1;
  while (i < last && (code[i] as string).trim() === "") {
    i += 1;
  }
  if (code[i] !== "{") {
    const end = code.indexOf(";", i);
    return code.slice(from, end === -1 || end > last ? last : end);
  }
  for (let depth = 0; i < last; i += 1) {
    if (code[i] === "{") {
      depth += 1;
    } else if (code[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        break;
      }
    }
  }
  return code.slice(from, i);
}

/** Routes matched by a regular expression on the path, with the methods tested beside the match. */
export function patternRoutesIn(code: string): { path: string; methods: Method[] }[] {
  const routes: { path: string; methods: Method[] }[] = [];
  for (const match of code.matchAll(PATH_MATCH)) {
    const name = match[1];
    let body = match[2] as string;
    const endings = ENDINGS.exec(body);
    const tails = endings === null ? [] : (endings[1] as string).split("|").map((tail) => tail.replace(/\\\//g, "/"));
    if (endings !== null) {
      body = body.slice(0, endings.index);
    }
    const base = pathFromPattern(body);
    if (base === undefined) {
      continue;
    }
    const methodsBy = new Map<string, Set<Method>>([[base, new Set()]]);
    for (const tail of tails) {
      methodsBy.set(`${base}${tail}`, new Set());
    }
    if (name !== undefined) {
      const id = escapeForRegExp(name);
      const method = String.raw`(?:req(?:uest)?\.method|method)\s*===?\s*["'](GET|POST|PUT|PATCH|DELETE)["']`;
      // `job && method === "GET"`, `method === "GET" && job`, and `!one[2] && method === "GET"`.
      const plain = [
        new RegExp(String.raw`(?<![\w$.])!?${id}(?:\[\d+\])?\s*&&\s*${method}`, "g"),
        new RegExp(String.raw`${method}\s*&&\s*!?${id}\b(?!\s*\[\d+\]\s*===)`, "g"),
      ];
      for (const test of plain) {
        for (const hit of code.matchAll(test)) {
          methodsBy.get(base)?.add(hit[1] as Method);
        }
      }
      // `one[2] === "/undo" && method === "POST"`: the method belongs to that ending.
      const ending = new RegExp(String.raw`(?<![\w$.])${id}\[\d+\]\s*===?\s*["'](\/[\w-]+)["']\s*&&\s*${method}`, "g");
      for (const hit of code.matchAll(ending)) {
        methodsBy.get(`${base}${hit[1] as string}`)?.add(hit[2] as Method);
      }
      // `if (job) { if (method === "PATCH") ... }`: the methods tested inside its block.
      if (tails.length === 0 && methodsBy.get(base)?.size === 0) {
        for (const block of code.matchAll(new RegExp(String.raw`\bif\s*\(\s*${id}\b`, "g"))) {
          for (const hit of governedBy(code, block.index + block[0].length).matchAll(ANY_METHOD_TEST)) {
            methodsBy.get(base)?.add("GET").add(hit[1] as Method);
          }
        }
      }
    }
    for (const [path, methods] of methodsBy) {
      // No method tested beside it: any method could reach it.
      routes.push({ path, methods: methods.size > 0 ? [...methods] : ["GET", "POST"] });
    }
  }
  return routes;
}

/** The routes one source file declares, as path and methods. */
export function expressRoutesIn(source: string): Pick<ApiRoute, "path" | "methods">[] {
  const code = codeOnly(source);
  return routesIn(code, declaredRoutes([{ path: "/server.ts", code }], "/"), true);
}

/** `compared` also reads paths the code compares by hand, which in a page's code only say where the visitor is. */
function routesIn(
  code: string,
  declaredHere: readonly { path: string; verb: Method | "ALL" }[],
  compared: boolean,
): Pick<ApiRoute, "path" | "methods">[] {
  const found = new Map<string, Set<Method>>();
  const add = (path: string, methods: Method[]): void => {
    const key = contractPath(path);
    const seen = found.get(key) ?? new Set<Method>();
    for (const method of methods) {
      seen.add(method);
    }
    found.set(key, seen);
  };

  for (const { path, verb } of declaredHere) {
    add(path, verb === "ALL" ? ALL_METHODS : [verb]);
  }
  const listed = (): Pick<ApiRoute, "path" | "methods">[] =>
    [...found.entries()].map(([path, methods]) => ({ path, methods: ALL_METHODS.filter((method) => methods.has(method)) }));
  if (!compared) {
    return listed();
  }
  const withMethod = new Set<string>();
  for (const match of code.matchAll(METHOD_THEN_PATH)) {
    add(match[4] as string, [match[2] as Method]);
    withMethod.add(contractPath(match[4] as string));
  }
  for (const match of code.matchAll(PATH_THEN_METHOD)) {
    add(match[2] as string, [match[4] as Method]);
    withMethod.add(contractPath(match[2] as string));
  }
  // A path compared first and the method inside: `if (path === "/x") { if (method === "DELETE") ... }`.
  // With no method beside the path a GET may reach it too, so GET is always
  // listed, and POST as well when no method is named anywhere in the block.
  const declared = new Set(found.keys());
  for (const match of code.matchAll(PATH_ONLY)) {
    const path = contractPath(match[2] as string);
    const inside = [...governedBy(code, match.index + match[0].length).matchAll(ANY_METHOD_TEST)].map(
      (hit) => hit[1] as Method,
    );
    if (inside.length > 0) {
      add(path, inside);
    }
    if (!withMethod.has(path) && !declared.has(path)) {
      add(path, inside.length > 0 ? ["GET"] : ["GET", "POST"]);
    }
  }

  for (const route of patternRoutesIn(code)) {
    add(route.path, route.methods);
  }

  return listed();
}

function walk(dir: string, out: string[], skip: ReadonlySet<string> = SKIP): void {
  if (out.length >= MAX_FILES) {
    return;
  }
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!skip.has(entry.name) && !entry.name.startsWith(".")) {
        walk(join(dir, entry.name), out, skip);
      }
    } else if (CODE_FILE.test(entry.name) && !/\.(?:test|spec)\./.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
}

/**
 * Routes declared by a plain Node server, read from the folders one is usually
 * kept in and the project folder itself. When they hold none, the rest of the
 * project is read, apart from other apps in it. Each is marked
 * `confidence: "pattern"`.
 */
export function discoverExpressRoutes(appDir: string): ApiRoute[] {
  const inFolders = (names: string[]): string[] => {
    const files: string[] = [];
    names.forEach((name) => walk(join(appDir, name), files));
    return files;
  };
  const top: string[] = [];
  try {
    for (const entry of readdirSync(appDir, { withFileTypes: true })) {
      if (entry.isFile() && CODE_FILE.test(entry.name) && !/\.(?:test|spec|config)\./.test(entry.name)) {
        top.push(join(appDir, entry.name));
      }
    }
  } catch {
    return [];
  }
  const server = [...inFolders(SERVER_FOLDERS), ...top];
  const found = readRoutes(appDir, [...server, ...inFolders(OTHER_FOLDERS)], new Set(server));
  if (found.length > 0) {
    return found;
  }
  const everything: string[] = [];
  walk(appDir, everything, new Set([...SKIP, ...NOT_THIS_APP]));
  return readRoutes(appDir, everything, new Set(server));
}

/** The routes in these files. `server` are those whose compared paths count. */
function readRoutes(appDir: string, paths: string[], server: ReadonlySet<string>): ApiRoute[] {
  const files = [...new Set(paths)].sort().flatMap((path) => {
    const source = readTextFile(path, MAX_BYTES);
    return source === undefined ? [] : [{ path, code: codeOnly(source) }];
  });
  const declared = new Map<string, ReturnType<typeof declaredRoutes>>();
  for (const route of declaredRoutes(files, appDir)) {
    declared.set(route.file, [...(declared.get(route.file) ?? []), route]);
  }

  const byPath = new Map<string, ApiRoute>();
  for (const { path, code } of files) {
    for (const route of routesIn(code, declared.get(path) ?? [], server.has(path) && !/x$/.test(path))) {
      const seen = byPath.get(route.path);
      if (seen === undefined) {
        byPath.set(route.path, {
          path: route.path,
          methods: route.methods,
          file: relative(appDir, path).split(sep).join("/"),
          confidence: "pattern",
        });
      } else {
        seen.methods = ALL_METHODS.filter(
          (method) => seen.methods.includes(method) || route.methods.includes(method),
        );
      }
    }
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
