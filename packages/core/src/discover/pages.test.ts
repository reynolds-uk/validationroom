import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverPages } from "./pages.js";

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function app(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-pages-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const NEXT = JSON.stringify({ dependencies: { next: "16" } });

describe("discoverPages", () => {
  it("reads App Router pages, without groups, slots and private folders", () => {
    const dir = app({
      "package.json": NEXT,
      "src/app/page.tsx": "",
      "src/app/(shop)/orders/[id]/page.tsx": "",
      "src/app/@modal/login/page.tsx": "",
      "src/app/_lib/page.tsx": "",
      "src/app/orders/layout.tsx": "",
    });
    expect(discoverPages(dir)).toEqual(["/", "/orders/*"]);
  });

  it("reads the Pages Router only in a Next.js app", () => {
    const files = { "pages/index.tsx": "", "pages/notes/[id].tsx": "", "pages/_app.tsx": "", "pages/api/hello.ts": "" };
    expect(discoverPages(app({ ...files, "package.json": NEXT }))).toEqual(["/", "/api/hello", "/notes/*"]);
    expect(discoverPages(app({ ...files, "package.json": "{}" }))).toEqual([]);
  });

  it("reads TanStack Start pages, and leaves server routes and layouts to others", () => {
    const dir = app({
      "package.json": "{}",
      "src/routes/index.tsx": 'export const Route = createFileRoute("/")({ component: Home });',
      "src/routes/_authed.tsx": 'export const Route = createFileRoute("/_authed")({ component: Layout });',
      "src/routes/_authed/notes.$id.tsx": 'export const Route = createFileRoute("/_authed/notes/$id")({ component: Note });',
      "src/routes/api/notes.ts": 'export const Route = createFileRoute("/api/notes")({ server: { handlers: { GET: () => {} } } });',
    });
    expect(discoverPages(dir)).toEqual(["/", "/notes/*"]);
  });
});
