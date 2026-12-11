import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { discoverApiRoutes } from "./routes.js";

const fixtureAppDir = fileURLToPath(
  new URL("../../../../fixtures/expenses/base/app/app", import.meta.url),
);

describe("discoverApiRoutes on the fixture app", () => {
  it("finds both route handlers with their methods", () => {
    const routes = discoverApiRoutes(fixtureAppDir);

    expect(routes).toEqual([
      { path: "/api/expenses", methods: ["POST"], file: "api/expenses/route.ts" },
      { path: "/api/expenses/*", methods: ["GET"], file: "api/expenses/[id]/route.ts" },
    ]);
  });
});

describe("discoverApiRoutes conventions", () => {
  const scratch = mkdtempSync(join(tmpdir(), "vr-routes-"));

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  function write(relativePath: string, source: string): void {
    const file = join(scratch, relativePath);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, source);
  }

  it("drops route groups, turns dynamic segments into wildcards and orders methods", () => {
    write(
      "app/(marketing)/pricing/route.ts",
      `export async function GET() { return new Response("ok"); }`,
    );
    write(
      "app/api/items/[id]/route.ts",
      [
        `export async function DELETE() {}`,
        `export const GET = async () => {}`,
        `export { PATCH };`,
      ].join("\n"),
    );
    write("app/api/plain/route.ts", `export function HEAD() {}`);
    write("app/api/plain/helpers.ts", `export function GET() {}`);
    write("app/_private/route.ts", `export function GET() {}`);

    const routes = discoverApiRoutes(join(scratch, "app"));

    expect(routes).toEqual([
      {
        path: "/api/items/*",
        methods: ["GET", "PATCH", "DELETE"],
        file: "api/items/[id]/route.ts",
      },
      { path: "/api/plain", methods: ["HEAD"], file: "api/plain/route.ts" },
      { path: "/pricing", methods: ["GET"], file: "(marketing)/pricing/route.ts" },
    ]);
  });

  it("accepts the folder that contains app/ as well as app/ itself", () => {
    expect(discoverApiRoutes(scratch)).toEqual(discoverApiRoutes(join(scratch, "app")));
  });

  it("finds nothing in a folder that isn't a Next.js App Router project", () => {
    write("plain/server.js", "export function GET() {}");
    write("plain/api/route.ts", "export function GET() {}");
    expect(discoverApiRoutes(join(scratch, "plain"))).toEqual([]);
  });

  it("reads src/app and never walks node_modules", () => {
    write("srcapp/src/app/api/notes/route.ts", "export function GET() {}");
    write("srcapp/src/app/node_modules/pkg/route.ts", "export function GET() {}");
    expect(discoverApiRoutes(join(scratch, "srcapp")).map((route) => route.path)).toEqual([
      "/api/notes",
    ]);
  });

  it("returns an empty list when there are no route handlers", () => {
    mkdirSync(join(scratch, "empty"), { recursive: true });
    expect(discoverApiRoutes(join(scratch, "empty"))).toEqual([]);
  });
});
