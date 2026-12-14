import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { ServerFunction } from "../types/app-model.js";

// TanStack Start server functions (what newer Lovable apps use for server
// code that isn't a route):
//   export const saveNote = createServerFn({ method: "POST" }).handler(...)
// The browser calls each one at /_serverFn/<id>, where the id is made at build
// time, so the source can only say which exist: the name, the file and the
// method (GET unless the options say POST). No source is executed.

const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage"]);
const DEFINITION = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*createServerFn\s*\(([^)]*)\)/g;
const MAX_FILES = 4000;
const MAX_BYTES = 400_000;

/** Server functions defined in one source file. */
export function serverFunctionsIn(source: string): Pick<ServerFunction, "name" | "method">[] {
  // Comments can hold examples; they aren't definitions.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const found: Pick<ServerFunction, "name" | "method">[] = [];
  for (const match of code.matchAll(DEFINITION)) {
    const [, name = "", options = ""] = match;
    const method = /\bmethod\s*:\s*["'`]POST["'`]/i.test(options) ? "POST" : "GET";
    found.push({ name, method });
  }
  return found;
}

function walk(dir: string, out: string[]): void {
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
      if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) {
        walk(join(dir, entry.name), out);
      }
    } else if (CODE_FILE.test(entry.name) && !/\.(?:test|spec)\./.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
}

/** Every TanStack Start server function in the project's src/ or app/ folder. */
export function discoverServerFunctions(appDir: string): ServerFunction[] {
  const found: ServerFunction[] = [];
  for (const root of [join(appDir, "src"), join(appDir, "app")]) {
    if (!existsSync(root) || !statSync(root).isDirectory()) {
      continue;
    }
    const files: string[] = [];
    walk(root, files);
    for (const file of files) {
      let source: string;
      try {
        if (statSync(file).size > MAX_BYTES) {
          continue;
        }
        source = readFileSync(file, "utf-8");
      } catch {
        continue;
      }
      if (!source.includes("createServerFn")) {
        continue;
      }
      for (const fn of serverFunctionsIn(source)) {
        found.push({ ...fn, file: relative(appDir, file).split(sep).join("/") });
      }
    }
  }
  return found.sort((a, b) => `${a.file}#${a.name}`.localeCompare(`${b.file}#${b.name}`));
}
