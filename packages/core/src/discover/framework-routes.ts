import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { ApiRoute } from "../types/app-model.js";
import { codeOnly } from "./express-routes.js";

// Routes and pages of the frameworks that keep them in files of their own:
// SvelteKit, Nuxt, React Router (and Remix), Astro and NestJS. Next.js and
// TanStack Start are read in routes.ts and pages.ts. Each reader only runs when
// package.json names the framework, because several use the same folder names
// for different things. No source is executed.

type Method = ApiRoute["methods"][number];
export interface FoundRoutes {
  routes: ApiRoute[];
  pages: string[];
}

const METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const EVERY: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const MOST_FILES = 5000;

const posix = (path: string): string => path.split(sep).join("/");

function read(path: string): string {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return "";
  }
}

export function dependenciesOf(appDir: string): Set<string> {
  try {
    const pkg = JSON.parse(read(join(appDir, "package.json"))) as Record<string, object | undefined>;
    return new Set([...Object.keys(pkg["dependencies"] ?? {}), ...Object.keys(pkg["devDependencies"] ?? {})]);
  } catch {
    return new Set();
  }
}

/** Every file under a folder, as paths from it with forward slashes. */
function filesUnder(root: string): string[] {
  const found: string[] = [];
  const folders = [root];
  for (let folder = folders.pop(); folder !== undefined && found.length < MOST_FILES; folder = folders.pop()) {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
        folders.push(join(folder, entry.name));
      } else if (entry.isFile() && !/\.(?:test|spec|d)\.[cm]?[jt]sx?$/.test(entry.name)) {
        found.push(posix(relative(root, join(folder, entry.name))));
      }
    }
  }
  return found.sort();
}

const address = (segments: readonly string[]): string => `/${segments.filter((segment) => segment !== "").join("/")}`;
/** "[id]", "[...rest]", "[[lang]]" and "post-[id]" all have a variable part. */
const bracketed = (segment: string): string => (segment.includes("[") ? "*" : segment);
const isGroup = (segment: string): boolean => segment.startsWith("(") && segment.endsWith(")");

/** True when a module exports the name, as a function, a value or in a list. */
function exportsName(source: string, name: string): boolean {
  return (
    new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function\\*?|const|let|var)\\s+${name}\\b`).test(source) ||
    [...source.matchAll(/\bexport\s*\{([^}]*)\}/g)].some((list) =>
      (list[1] ?? "").split(",").some((item) => item.trim().split(/\s+as\s+/).pop()?.trim() === name),
    )
  );
}

function exportedMethods(source: string, everything: string): Method[] {
  const code = codeOnly(source);
  return exportsName(code, everything) ? EVERY : METHODS.filter((method) => exportsName(code, method));
}

/** src/routes/(app)/orders/[id]/+server.ts answers /orders/*; +page.svelte is a page. */
function svelteKit(appDir: string): FoundRoutes {
  const root = join(appDir, "src", "routes");
  const found: FoundRoutes = { routes: [], pages: [] };
  for (const file of filesUnder(root)) {
    const segments = file.split("/");
    const name = segments.pop() ?? "";
    const path = address(segments.filter((segment) => !isGroup(segment)).map(bracketed));
    if (/^\+server\.[jt]s$/.test(name)) {
      found.routes.push({ path, methods: exportedMethods(read(join(root, file)), "fallback"), file: `src/routes/${file}` });
    } else if (/^\+page(?:@[^.]*)?\.svelte$/.test(name)) {
      found.pages.push(path);
    }
  }
  return found;
}

const NUXT_METHOD = /\.(get|post|put|patch|delete|head|options)$/;
const READS_A_BODY = /\bread(?:Validated|Raw)?Body\s*\(|\bread(?:Multipart)?FormData\s*\(/;

/** server/api/people.get.ts answers GET /api/people. With no method in its name, a handler that reads a body is taken as a POST. */
function nuxt(appDir: string): FoundRoutes {
  const found: FoundRoutes = { routes: [], pages: [] };
  for (const [folder, prefix] of [["server/api", ["api"]], ["server/routes", []]] as const) {
    const root = join(appDir, folder);
    for (const file of filesUnder(root).filter((name) => /\.[cm]?[jt]s$/.test(name))) {
      const bare = file.replace(/\.[cm]?[jt]s$/, "").replace(/\.(?:dev|prod)$/, "");
      const named = NUXT_METHOD.exec(bare)?.[1]?.toUpperCase() as Method | undefined;
      const segments = bare.replace(NUXT_METHOD, "").split("/").filter((segment) => !isGroup(segment));
      if (segments[segments.length - 1] === "index") {
        segments.pop();
      }
      found.routes.push({
        path: address([...prefix, ...segments.map(bracketed)]),
        methods: [named ?? (READS_A_BODY.test(codeOnly(read(join(root, file)))) ? "POST" : "GET")],
        file: `${folder}/${file}`,
      });
    }
  }
  const pages = ["app/pages", "pages", "src/pages"].map((folder) => join(appDir, folder)).find((folder) => existsSync(folder));
  if (pages === undefined) {
    found.pages.push("/");
    return found;
  }
  for (const file of filesUnder(pages).filter((name) => name.endsWith(".vue"))) {
    const segments = file.replace(/(?:\.(?:client|server))?\.vue$/, "").split("/").filter((segment) => !isGroup(segment));
    if (segments[segments.length - 1] === "index") {
      segments.pop();
    }
    found.pages.push(address(segments.map(bracketed)));
  }
  return found;
}

/** src/pages/api/people.ts holds a route; an .astro or Markdown file is a page. */
function astro(appDir: string): FoundRoutes {
  const root = join(appDir, "src", "pages");
  const found: FoundRoutes = { routes: [], pages: [] };
  for (const file of filesUnder(root)) {
    const kind = /\.(astro|mdx?|html|[cm]?[jt]s)$/.exec(file)?.[1];
    const segments = file.replace(/\.[^./]+$/, "").split("/");
    if (kind === undefined || segments.some((segment) => segment.startsWith("_"))) {
      continue;
    }
    if (segments[segments.length - 1] === "index") {
      segments.pop();
    }
    const path = address(segments.map(bracketed));
    if (/[jt]s$/.test(kind)) {
      found.routes.push({ path, methods: exportedMethods(read(join(root, file)), "ALL"), file: `src/pages/${file}` });
    } else {
      found.pages.push(path);
    }
  }
  return found;
}

/** The text up to the bracket that closes the one before `from`. Quoted text is skipped. */
function insideBrackets(source: string, from: number): string {
  let depth = 1;
  let quote = "";
  for (let at = from; at < source.length; at += 1) {
    const char = source.charAt(at);
    if (quote !== "") {
      if (char === "\\") {
        at += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if ("([{".includes(char)) {
      depth += 1;
    } else if (")]}".includes(char)) {
      depth -= 1;
      if (depth === 0) {
        return source.slice(from, at);
      }
    }
  }
  return source.slice(from);
}

interface RouteModule {
  segments: string[];
  file: string;
}

/** route("api/people", "routes/people.ts", [...]), index(...), layout(...) and prefix(...) in app/routes.ts. */
function configuredModules(source: string, above: string[] = [], depth = 0): RouteModule[] {
  const found: RouteModule[] = [];
  const call = /\b(route|index|layout|prefix)\s*\(/g;
  for (let match = call.exec(source); match !== null && depth < 12; match = call.exec(source)) {
    const from = match.index + match[0].length;
    const args = insideBrackets(source, from);
    call.lastIndex = from + args.length;
    const kind = match[1];
    const children = args.indexOf("[");
    const texts = [...(children < 0 ? args : args.slice(0, children)).matchAll(/(["'`])((?:(?!\1).)*)\1/g)].map((text) => text[2] ?? "");
    const own = kind === "route" || kind === "prefix" ? (texts[0] ?? "").split("/") : [];
    const segments = [...above, ...own];
    const file = kind === "route" ? texts[1] : kind === "index" ? texts[0] : undefined;
    if (file !== undefined) {
      found.push({ segments, file });
    }
    if (children >= 0) {
      found.push(...configuredModules(args.slice(children), segments, depth + 1));
    }
  }
  return found;
}

/** app/routes/api.people.$id.ts or app/routes/api.people.$id/route.ts, the names Remix and flatRoutes() read. */
function namedModules(root: string): RouteModule[] {
  return filesUnder(root).flatMap((file) => {
    const parts = file.split("/");
    if (!/\.[cm]?[jt]sx?$/.test(file) || parts.length > 2 || (parts.length === 2 && !/^(?:route|index)\.[^.]+$/.test(parts[1] ?? ""))) {
      return [];
    }
    const name = parts.length === 2 ? (parts[0] ?? "") : file.replace(/\.[^.]+$/, "");
    // [.] is a dot in the address and not a step in it.
    const segments = name
      .replace(/\[([^\]]*)\]/g, (_, kept: string) => kept.replaceAll(".", "\u0000"))
      .split(".")
      .filter((segment) => !segment.startsWith("_") && !isGroup(segment))
      .map((segment) => segment.replace(/_$/, "").replaceAll("\u0000", "."));
    return [{ segments, file: `routes/${file}` }];
  });
}

/** A route module with something to show is a page. One with only a loader or an action is a route. */
function reactRouter(appDir: string): FoundRoutes {
  const found: FoundRoutes = { routes: [], pages: [] };
  const app = join(appDir, "app");
  const config = codeOnly(["routes.ts", "routes.js", "routes.mts"].map((name) => read(join(app, name))).find((text) => text !== "") ?? "");
  const modules = [
    ...configuredModules(config),
    ...(config === "" || /\bflatRoutes\s*\(/.test(config) ? namedModules(join(app, "routes")) : []),
  ];
  for (const { segments, file } of modules) {
    const path = address(
      segments.filter((segment) => !segment.endsWith("?")).map((segment) => (segment.startsWith(":") || segment.startsWith("$") || segment === "*" ? "*" : segment)),
    );
    const source = codeOnly(read(join(app, file)));
    if (/\bexport\s+default\b|\bas\s+default\b/.test(source)) {
      found.pages.push(path);
      continue;
    }
    const methods: Method[] = [
      ...(exportsName(source, "loader") ? (["GET"] as const) : []),
      ...(exportsName(source, "action") ? (["POST"] as const) : []),
    ];
    if (methods.length > 0) {
      found.routes.push({ path, methods, file: `app/${posix(file).replace(/^\.\//, "")}` });
    }
  }
  return found;
}

/** @Controller("people") with @Get(":id") inside, under the prefix the app sets for everything. */
function nest(appDir: string): FoundRoutes {
  const root = join(appDir, "src");
  const found: FoundRoutes = { routes: [], pages: [] };
  const files = filesUnder(root).filter((file) => /\.[cm]?[jt]s$/.test(file));
  const main = files.filter((file) => /^(?:main|bootstrap)\./.test(basename(file))).map((file) => codeOnly(read(join(root, file)))).join("\n");
  const prefix = /\.setGlobalPrefix\s*\(\s*(["'`])([^"'`]*)\1/.exec(main)?.[2] ?? "";
  const named = (args: string): string => /(["'`])([^"'`]*)\1/.exec(args)?.[2] ?? "";
  for (const file of files) {
    const source = codeOnly(read(join(root, file)));
    let controller: string | undefined;
    for (const match of source.matchAll(/@(Controller|Get|Post|Put|Patch|Delete|All)\s*\(/g)) {
      const args = insideBrackets(source, (match.index ?? 0) + match[0].length);
      const kind = match[1] ?? "";
      if (kind === "Controller") {
        controller = named(args);
      } else if (controller !== undefined) {
        const segments = [prefix, controller, named(args)].flatMap((part) => part.split("/"));
        found.routes.push({
          path: address(segments.map((segment) => (segment.startsWith(":") || segment.includes("*") ? "*" : segment))),
          methods: kind === "All" ? EVERY : [kind.toUpperCase() as Method],
          file: `src/${file}`,
        });
      }
    }
  }
  return found;
}

export function isReactRouterApp(uses: ReadonlySet<string>): boolean {
  return [...uses].some((name) => name === "@react-router/dev" || name === "@remix-run/dev");
}

/** Routes and pages for whichever of these frameworks the app uses. */
export function discoverFrameworkRoutes(appDir: string): FoundRoutes {
  const uses = dependenciesOf(appDir);
  const readers = [
    ...(uses.has("@sveltejs/kit") ? [svelteKit] : []),
    ...(uses.has("nuxt") ? [nuxt] : []),
    ...(uses.has("astro") ? [astro] : []),
    ...(isReactRouterApp(uses) ? [reactRouter] : []),
    ...(uses.has("@nestjs/core") ? [nest] : []),
  ];
  const all = readers.map((reader) => reader(appDir));
  return {
    routes: all.flatMap((found) => found.routes).filter((route) => route.methods.length > 0),
    pages: all.flatMap((found) => found.pages),
  };
}
