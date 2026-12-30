import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { ApiRoute } from "../types/app-model.js";
import { discoverExpressRoutes } from "./express-routes.js";
import { dependenciesOf, discoverFrameworkRoutes, isReactRouterApp } from "./framework-routes.js";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

const ROUTE_FILE = /^route\.(?:ts|tsx|js|jsx|mjs)$/;

/**
 * Reads Next.js App Router route handlers, and TanStack Start server routes
 * (see below), from a project folder and returns the
 * paths and HTTP methods they export. Dynamic segments become `*`, matching the
 * contract convention (`GET /api/expenses/*`). No source is executed.
 *
 * Pass either the `app/` directory itself or the project folder that contains
 * it; the latter is what a person types from a repo root.
 */
export function discoverApiRoutes(appDir: string): ApiRoute[] {
  const routes: ApiRoute[] = [];
  // React Router and Remix keep other things in app/, some in files of the same name.
  const routeDir = isReactRouterApp(dependenciesOf(appDir)) ? undefined : resolveRouteDir(appDir);
  if (routeDir !== undefined) {
    const files: string[] = [];
    walk(routeDir, files);
    for (const file of files) {
      const segments = routeSegments(routeDir, file);
      routes.push({
        path: `/${segments.join("/")}`,
        methods: exportedMethods(readFileSync(file, "utf-8")),
        file: toPosix(relative(routeDir, file)),
      });
    }
  }
  routes.push(...discoverTanStackRoutes(appDir));
  routes.push(...discoverFrameworkRoutes(appDir).routes);
  // A plain Node server: found by pattern, after the file-based routes so a
  // route a framework file declares keeps its place and is not marked a guess.
  routes.push(...discoverExpressRoutes(appDir));

  // One entry per path; a path found twice keeps every method either found.
  const byPath = new Map<string, ApiRoute>();
  for (const route of routes) {
    const seen = byPath.get(route.path);
    if (seen === undefined) {
      byPath.set(route.path, route);
    } else {
      seen.methods = HTTP_METHODS.filter(
        (method) => seen.methods.includes(method) || route.methods.includes(method),
      );
    }
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

// TanStack Start (what newer Lovable apps use) declares server routes in
// file-based route modules under src/routes (app/routes before v1.121):
//   createFileRoute("/api/notes/$id")({ server: { handlers: { GET, POST } } })
// and, in older versions, createServerFileRoute("/api/notes/$id").methods({...})
// or createAPIFileRoute("/api/notes/$id")({ GET, POST }). The route's path is
// read from the string in the file, which is the URL TanStack serves; files
// with no server handlers are pages and are skipped. No source is executed.

const TANSTACK_ROUTE_FILE = /\.(?:ts|tsx|js|jsx|mjs)$/;
const TANSTACK_CALL =
  /\b(createFileRoute|createServerFileRoute|createAPIFileRoute)\s*\(\s*(["'`])([^"'`]*)\2\s*\)/;

/** Server routes declared by TanStack Start route modules in the folder. */
export function discoverTanStackRoutes(appDir: string): ApiRoute[] {
  const routes: ApiRoute[] = [];
  for (const routesDir of [join(appDir, "src", "routes"), join(appDir, "app", "routes")]) {
    if (!existsSync(routesDir) || !statSync(routesDir).isDirectory()) {
      continue;
    }
    const files: string[] = [];
    walkAll(routesDir, files);
    for (const file of files) {
      const route = tanStackRoute(readFileSync(file, "utf-8"));
      if (route !== undefined) {
        routes.push({ ...route, file: toPosix(relative(appDir, file)) });
      }
    }
  }
  return routes;
}

function walkAll(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && !entry.name.startsWith(".")) {
        walkAll(join(dir, entry.name), out);
      }
    } else if (TANSTACK_ROUTE_FILE.test(entry.name) && !entry.name.startsWith("-")) {
      out.push(join(dir, entry.name));
    }
  }
}

/** The URL path and methods of one TanStack Start route module, if it has server handlers. */
export function tanStackRoute(source: string): Pick<ApiRoute, "path" | "methods"> | undefined {
  const call = TANSTACK_CALL.exec(source);
  if (call === null) {
    return undefined;
  }
  const [, kind, , rawPath = ""] = call;
  // A page route has no server block; only API-style modules count.
  const body = source.slice(call.index);
  const handlers =
    kind === "createFileRoute"
      ? /\bserver\s*:\s*\{/.test(body)
        ? /\bhandlers\s*:/.exec(body)
        : null
      : kind === "createServerFileRoute"
        ? /\.methods\s*\(/.exec(body)
        : /\)\s*\(\s*\{/.exec(body);
  if (handlers === null) {
    return undefined;
  }
  const methods = handlerMethods(body.slice(handlers.index));
  if (methods.length === 0) {
    return undefined;
  }
  return { path: tanStackPath(rawPath), methods };
}

/** Methods named as handler keys: `GET: ...`, `GET(...)`, `async GET(...)`; ANY means all. */
function handlerMethods(source: string): HttpMethod[] {
  const found = new Set<string>();
  for (const match of source.matchAll(/(?:^|[\s{,])(?:async\s+)?["']?(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ANY)["']?\s*(?::|\()/g)) {
    found.add(match[1] as string);
  }
  if (found.has("ANY")) {
    return ["GET", "POST", "PUT", "PATCH", "DELETE"];
  }
  return HTTP_METHODS.filter((method) => found.has(method));
}

/**
 * A TanStack route path as a URL pattern: `$id`, `$` and `{-$id}` become `*`,
 * pathless `_layout` segments are dropped, a trailing `_` (which only changes
 * nesting) is removed, and `[.]` escapes become the character.
 */
export function tanStackPath(path: string): string {
  const segments = path
    .split("/")
    .filter((segment) => segment.length > 0 && !segment.startsWith("_"))
    .map((segment) => segment.replace(/\[(.)\]/g, "$1"))
    .map((segment) => (segment.endsWith("_") ? segment.slice(0, -1) : segment))
    .map((segment) => (/^\$|^\{-?\$/.test(segment) ? "*" : segment));
  return `/${segments.join("/")}`;
}

/**
 * Accepts the `app/` folder or its parent (or a parent with `src/app/`), so
 * both call styles work. A folder with no App Router `app/` folder has no
 * Next.js routes, so nothing is walked.
 */
function resolveRouteDir(appDir: string): string | undefined {
  for (const nested of [join(appDir, "app"), join(appDir, "src", "app")]) {
    if (existsSync(nested) && statSync(nested).isDirectory()) {
      return nested;
    }
  }
  return basename(appDir) === "app" && existsSync(appDir) ? appDir : undefined;
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (isSkippedDirectory(entry.name)) {
        continue;
      }
      walk(join(dir, entry.name), out);
    } else if (ROUTE_FILE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
}

/** Folders whose contents are never routes: private and parallel-route slots, hidden folders and dependencies. */
function isSkippedDirectory(name: string): boolean {
  return (
    name.startsWith("_") ||
    name.startsWith("@") ||
    name.startsWith(".") ||
    name === "node_modules"
  );
}

function isIgnoredSegment(name: string): boolean {
  // Next.js conventions: `(group)`, `@slot` and `_private` folders do not
  // appear in the URL path.
  return (
    name.startsWith("_") || name.startsWith("@") || (name.startsWith("(") && name.endsWith(")"))
  );
}

function routeSegments(appDir: string, file: string): string[] {
  const dir = toPosix(relative(appDir, file)).split("/").slice(0, -1);
  return dir
    .filter((segment) => segment.length > 0 && !isIgnoredSegment(segment))
    .map((segment) => (segment.startsWith("[") && segment.endsWith("]") ? "*" : segment));
}

function exportedMethods(source: string): HttpMethod[] {
  return HTTP_METHODS.filter((method) => {
    const patterns = [
      new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b`),
      new RegExp(`export\\s+(?:const|let|var)\\s+${method}\\b`),
      new RegExp(`export\\s*\\{[^}]*\\b${method}\\b[^}]*\\}`),
    ];
    return patterns.some((pattern) => pattern.test(source));
  });
}

function toPosix(value: string): string {
  return value.split(sep).join("/");
}

/** A folder inside a project that holds an app of its own, and how many routes were read there. */
export interface NestedApp {
  /** Path from the project folder, with forward slashes, e.g. "apps/server". */
  folder: string;
  routes: number;
}

/**
 * Apps kept inside a project that holds several (apps/*, packages/*,
 * services/*), each with its own package.json and at least one route. They
 * are listed, never merged into the project's own routes: each may be a
 * separate server on its own port, and a route asked of the wrong server
 * would look refused when it was never reached.
 */
export function discoverNestedApps(appDir: string): NestedApp[] {
  const found: NestedApp[] = [];
  for (const parent of ["apps", "packages", "services"]) {
    let names: string[];
    try {
      names = readdirSync(join(appDir, parent), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort();
    } catch {
      continue;
    }
    for (const name of names.slice(0, 50)) {
      const dir = join(appDir, parent, name);
      if (!existsSync(join(dir, "package.json"))) {
        continue;
      }
      const routes = discoverApiRoutes(dir).reduce((total, route) => total + route.methods.length, 0);
      if (routes > 0) {
        found.push({ folder: `${parent}/${name}`, routes });
      }
    }
  }
  return found;
}
