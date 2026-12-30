import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { discoverFrameworkRoutes } from "./framework-routes.js";
import { tanStackPath, tanStackRoute } from "./routes.js";

// The pages an app serves, read from where its framework keeps them. A page
// isn't a way to data by itself, but a page that used to send a visitor to
// sign in and now opens is worth knowing about. No source is executed.

const PAGE_FILE = /^page\.(?:tsx|ts|jsx|js|mdx)$/;
const PAGES_ROUTER_FILE = /\.(?:tsx|ts|jsx|js)$/;
const TANSTACK_PAGE = /\bcreateFileRoute\s*\(\s*(["'`])([^"'`]*)\1\s*\)/;

function files(dir: string, keep: (name: string) => boolean, skip: (name: string) => boolean): string[] {
  const found: string[] = [];
  const pending = [dir];
  while (pending.length > 0 && found.length < 2000) {
    const folder = pending.pop() ?? dir;
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && !entry.name.startsWith(".") && !skip(entry.name)) {
          pending.push(join(folder, entry.name));
        }
      } else if (keep(entry.name)) {
        found.push(join(folder, entry.name));
      }
    }
  }
  return found;
}

const variable = (segment: string): string =>
  segment.startsWith("[") && segment.endsWith("]") ? "*" : segment;

/** Next.js App Router pages: app/(group)/notes/[id]/page.tsx is /notes/*. */
function appRouterPages(root: string): string[] {
  // Slots (@modal), private folders (_lib) and intercepted routes ((.)photo) have no address of their own.
  return files(root, (name) => PAGE_FILE.test(name), (name) => /^(?:_|@|\(\.)/.test(name)).map((file) => {
    const segments = relative(root, file)
      .split(sep)
      .slice(0, -1)
      .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")))
      .map(variable);
    return `/${segments.join("/")}`;
  });
}

/** Next.js Pages Router: pages/notes/[id].tsx is /notes/*, and pages/api holds routes. */
function pagesRouterPages(root: string): string[] {
  return files(root, (name) => PAGES_ROUTER_FILE.test(name) && !/^_|\.(?:test|spec)\./.test(name), () => false).map(
    (file) => {
      const segments = relative(root, file)
        .replace(/\.[^.]+$/, "")
        .split(sep)
        .map(variable);
      if (segments[segments.length - 1] === "index") {
        segments.pop();
      }
      return `/${segments.join("/")}`;
    },
  );
}

/** TanStack Start: route modules with no server handlers are pages. */
function tanStackPages(root: string): string[] {
  return files(root, (name) => PAGES_ROUTER_FILE.test(name) && !name.startsWith("-"), () => false).flatMap((file) => {
    const source = readFileSync(file, "utf-8");
    const path = TANSTACK_PAGE.exec(source)?.[2];
    if (path === undefined || tanStackRoute(source) !== undefined) {
      return [];
    }
    // A layout route ("/_authed") has no address.
    const last = path.split("/").filter(Boolean).pop() ?? "";
    return last.startsWith("_") ? [] : [tanStackPath(path)];
  });
}

/** The paths of the app's pages, with * for a variable part. */
export function discoverPages(appDir: string): string[] {
  const pages = new Set<string>();
  for (const base of [appDir, join(appDir, "src")]) {
    if (existsSync(join(base, "app"))) {
      appRouterPages(join(base, "app")).forEach((page) => pages.add(page));
    }
    // A pages folder means the Pages Router only in a Next.js app.
    if (existsSync(join(base, "pages")) && isNext(appDir)) {
      pagesRouterPages(join(base, "pages")).forEach((page) => pages.add(page));
    }
  }
  for (const root of [join(appDir, "src", "routes"), join(appDir, "app", "routes")]) {
    if (existsSync(root)) {
      tanStackPages(root).forEach((page) => pages.add(page));
    }
  }
  discoverFrameworkRoutes(appDir).pages.forEach((page) => pages.add(page));
  return [...pages].sort();
}

function isNext(appDir: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(join(appDir, "package.json"), "utf-8")) as Record<
      string,
      Record<string, string> | undefined
    >;
    return (manifest["dependencies"]?.["next"] ?? manifest["devDependencies"]?.["next"]) !== undefined;
  } catch {
    return false;
  }
}
