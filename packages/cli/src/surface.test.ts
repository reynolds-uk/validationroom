import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppModel, Contract } from "@validationroom/core";
import { afterEach, describe, expect, it } from "vitest";
import { makeStyle } from "./style.js";
import { renderSurface, routeCovered, serverActionFiles, startsWithUseServer, surface, surfaceMarkdown, uncovered } from "./surface.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function app(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-surface-"));
  dirs.push(dir);
  mkdirSync(join(dir, "app", "editor"), { recursive: true });
  mkdirSync(join(dir, "supabase", "functions", "notify"), { recursive: true });
  mkdirSync(join(dir, "node_modules", "x"), { recursive: true });
  writeFileSync(join(dir, "app", "editor", "actions.ts"), "// editor\n'use server';\nexport async function save() {}\n");
  writeFileSync(join(dir, "app", "page.tsx"), "export default function Page() { return 'use server'; }\n");
  writeFileSync(join(dir, "node_modules", "x", "a.js"), "'use server';\n");
  return dir;
}

const table = (name: string) => ({ schema: "public", name, columns: [], rls_enabled: true, policies: [] });

const model: AppModel = {
  tables: [table("follows"), table("members")],
  views: [
    { schema: "public", name: "counts", security_invoker: false, anon_can_select: true, authenticated_can_select: true, base_tables: ["public.members"] },
  ],
  functions: [
    { schema: "public", name: "top_up", security_definer: true, anon_can_execute: true, authenticated_can_execute: true },
  ],
  storage_buckets: [{ id: "receipts", name: "receipts", public: false }],
  auth: { anon_key_enabled: true },
  server_functions: [{ name: "saveNote", method: "POST", file: "src/lib/notes.ts" }],
  api_routes: [
    { path: "/api/follow", methods: ["POST"] },
    { path: "/api/items/[id]", methods: ["GET"] },
  ],
};

const contract: Contract = {
  version: "0.1",
  app: { name: "demo" },
  rules: [
    { id: "private", type: "private", tables: ["public.follows", "public.counts"] },
    { id: "items", type: "route_auth", routes: ["GET /api/items/*"] },
  ],
};

describe("routeCovered", () => {
  it("matches methods, fixed parts and any-part stars", () => {
    expect(routeCovered("GET /api/items/*", "GET", "/api/items/[id]")).toBe(true);
    expect(routeCovered("GET /api/*", "GET", "/api/items/[id]")).toBe(true);
    expect(routeCovered("POST /api/items/*", "GET", "/api/items/[id]")).toBe(false);
    expect(routeCovered("GET /api/items", "GET", "/api/items/[id]")).toBe(false);
    expect(routeCovered("GET supabase:/rest/v1/items", "GET", "/rest/v1/items")).toBe(false);
  });
});

describe("startsWithUseServer", () => {
  it("looks past comments, and only at the first thing after them", () => {
    expect(startsWithUseServer("'use server';\n")).toBe(true);
    expect(startsWithUseServer('// one\n  // two\n/* three\n */ /** four */\n"use server"\n')).toBe(true);
    expect(startsWithUseServer('import x from "x";\n"use server";')).toBe(false);
    expect(startsWithUseServer('/* never closed "use server"')).toBe(false);
    expect(startsWithUseServer("")).toBe(false);
  });

  it("isn't slowed down by a file that is mostly comments", () => {
    const started = performance.now();
    expect(startsWithUseServer(`${"/**/".repeat(50_000)}x`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("surface", () => {
  it("lists every way in and what a rule tests, with the kinds that can't be tested yet", () => {
    const dir = app();
    expect(serverActionFiles(dir)).toEqual([join("app", "editor", "actions.ts")]);
    const ways = Object.fromEntries(surface(contract, model, dir).map((way) => [way.kind, way]));
    expect(ways["Tables"]).toMatchObject({ found: ["public.follows", "public.members"], tested: ["public.follows"] });
    expect(ways["Views"]?.tested).toEqual(["public.counts"]);
    expect(ways["Database functions"]).toMatchObject({ found: ["top_up"], tested: [], testable: true });
    expect(ways["Storage buckets"]?.tested).toEqual([]);
    expect(ways["API routes"]?.tested).toEqual(["GET /api/items/[id]"]);
    expect(ways["Server functions"]).toMatchObject({ found: ["saveNote"], tested: [], testable: true });
    expect(ways["Server actions"]?.found).toHaveLength(1);
    expect(ways["Edge functions"]?.found).toEqual(["notify"]);

    const text = renderSurface(surface(contract, model, dir), makeStyle(false)).join("\n");
    expect(text).toContain("Ways into your data");
    expect(text).toMatch(/! Tables\s+1 of 2 have a rule; none for public\.members/);
    expect(text).toMatch(/✓ Views\s+1 of 1 have a rule/);
    expect(text).toMatch(/! Database functions\s+0 of 1 have a rule; none for top_up\. To test: a check rule can call one/);
    expect(text).toMatch(/Edge functions\s+1 found; ValidationRoom doesn't test these yet: notify/);
    expect(text).toMatch(/– Server actions\s+1 found; ValidationRoom doesn't test these yet/);
    expect(surfaceMarkdown(surface(contract, model, dir))).toContain("| Server actions | 1 | 0 | ValidationRoom doesn't test these yet:");

    const gaps = uncovered(surface(contract, model, dir));
    expect(gaps.find((gap) => gap.kind === "Server functions")).toMatchObject({ name: "saveNote", testable: true });
    const withCheck: Contract = {
      ...contract,
      rules: [
        ...contract.rules,
        { id: "save-needs-sign-in", type: "check", as: "anon", request: "POST serverfn:saveNote", fail_if: { status: "2xx" } },
      ],
    };
    expect(surface(withCheck, model, dir).find((way) => way.kind === "Server functions")?.tested).toEqual(["saveNote"]);
    expect(gaps.every((gap) => gap.why.length > 0)).toBe(true);
    expect(text).toMatch(/\d+ parts? of the app ha(s|ve) no rule/);
    const markdown = surfaceMarkdown(surface(contract, model, dir));
    expect(markdown).toContain("## No rule covers");
    expect(markdown).toContain("- Server function `saveNote`.");
    expect(uncovered([{ kind: "Tables", found: ["a"], tested: ["a"], testable: true }])).toEqual([]);
  });

  it("leaves out kinds the app doesn't have, and counts a function a check calls", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-surface-"));
    dirs.push(dir);
    const called: Contract = {
      ...contract,
      rules: [{ id: "rpc", type: "check", as: "anon", request: "POST supabase:/rest/v1/rpc/top_up", fail_if: { status: "2xx" } }],
    };
    const ways = surface(called, { ...model, views: [], api_routes: [], server_functions: [] }, dir);
    expect(ways.map((way) => way.kind)).toEqual(["Tables", "Database functions", "Storage buckets"]);
    expect(ways[1]?.tested).toEqual(["top_up"]);
    expect(renderSurface([], makeStyle(false))).toEqual([]);
    expect(surfaceMarkdown([])).toBe("");
  });
});

describe("an app with no Supabase project", () => {
  const appOnlyModel: AppModel = {
    tables: [],
    storage_buckets: [],
    auth: { anon_key_enabled: false },
    api_routes: [{ path: "/api/notes", methods: ["GET"], confidence: "pattern" }],
  };
  const contract = {
    version: "0.1",
    app: { name: "x" },
    rules: [{ id: "r", type: "private_content", routes: ["GET /api/notes"], must_not_contain: ["x"] }],
  } as Contract;

  it("says its data is reached through the app only, and counts a private_content route as covered", () => {
    const ways = surface(contract, appOnlyModel, app(), true);
    expect(ways[0]).toMatchObject({ kind: "Tables", note: "reached through the app only" });
    expect(ways.find((way) => way.kind === "API routes")?.tested).toEqual(["GET /api/notes"]);
    expect(renderSurface(ways, makeStyle(false)).join("\n")).toContain("reached through the app only");
    expect(surfaceMarkdown(ways)).toContain("| Tables | 0 | 0 | reached through the app only |");
  });

  it("doesn't call a route the owner listed as public a gap", () => {
    const model: AppModel = {
      ...appOnlyModel,
      api_routes: [
        { path: "/api/notes", methods: ["GET"], confidence: "pattern" },
        { path: "/api/health", methods: ["GET"], confidence: "pattern" },
      ],
    };
    const listed = { ...contract, routes: { public: ["get /api/health"] } } as Contract;
    const ways = surface(listed, model, app(), true);
    const routes = ways.find((way) => way.kind === "API routes");
    expect(routes).toMatchObject({ found: ["GET /api/notes"], tested: ["GET /api/notes"], open: 1 });
    expect(uncovered(ways).filter((gap) => gap.kind === "API routes")).toEqual([]);
    expect(renderSurface(ways, makeStyle(false)).join("\n")).toMatch(
      /✓ API routes\s+1 of 1 have a rule; 1 listed as public, so it isn't tested/,
    );
    expect(surfaceMarkdown(ways)).toContain("| API routes | 1 | 1 | 1 listed as public, so not tested |");
  });

  it("leaves the line out for a Supabase app", () => {
    expect(surface(contract, appOnlyModel, app()).some((way) => way.note !== undefined)).toBe(false);
  });
});
