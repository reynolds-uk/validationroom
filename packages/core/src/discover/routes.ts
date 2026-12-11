import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { ApiRoute } from "../types/app-model.js";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

const ROUTE_FILE = /^route\.(?:ts|tsx|js|jsx|mjs)$/;

/**
 * Reads Next.js App Router route handlers from a directory and returns the
 * paths and HTTP methods they export. Dynamic segments become `*`, matching the
 * contract convention (`GET /api/expenses/*`). No source is executed.
 *
 * Pass either the `app/` directory itself or the project folder that contains
 * it; the latter is what a person types from a repo root.
 */
export function discoverApiRoutes(appDir: string): ApiRoute[] {
  const routeDir = resolveRouteDir(appDir);
  if (routeDir === undefined) {
    return [];
  }
  const files: string[] = [];
  walk(routeDir, files);

  const routes = files.map((file) => {
    const segments = routeSegments(routeDir, file);
    return {
      path: `/${segments.join("/")}`,
      methods: exportedMethods(readFileSync(file, "utf-8")),
      file: toPosix(relative(routeDir, file)),
    };
  });

  routes.sort((a, b) => a.path.localeCompare(b.path));
  return routes;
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
