import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { discoverApiRoutes, discoverTanStackRoutes, tanStackPath, tanStackRoute } from "./routes.js";

// The shapes below are the ones in real TanStack Start apps built with Lovable.

describe("tanStackPath", () => {
  it("turns a TanStack route path into the contract's URL pattern", () => {
    expect(tanStackPath("/api/notes")).toBe("/api/notes");
    expect(tanStackPath("/api/notes/$id")).toBe("/api/notes/*");
    expect(tanStackPath("/files/$")).toBe("/files/*");
    expect(tanStackPath("/posts/{-$page}")).toBe("/posts/*");
    expect(tanStackPath("/admin/_protected/notes_/$noteId")).toBe("/admin/notes/*");
    expect(tanStackPath("/robots[.]txt")).toBe("/robots.txt");
    expect(tanStackPath("/")).toBe("/");
  });
});

describe("tanStackRoute", () => {
  it("reads a createFileRoute server route and its handlers", () => {
    const source = `
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/notes/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => Response.json({ id: params.id }),
      DELETE: async () => new Response(null, { status: 204 }),
    },
  },
});`;
    expect(tanStackRoute(source)).toEqual({ path: "/api/notes/*", methods: ["GET", "DELETE"] });
  });

  it("counts ANY as every method", () => {
    const source = `export const Route = createFileRoute('/.mcp/invoke-tool/$tool')({
  server: { handlers: { ANY: handler } },
});`;
    expect(tanStackRoute(source)?.methods).toEqual(["GET", "POST", "PUT", "PATCH", "DELETE"]);
  });

  it("reads the older server-file and API-file routes", () => {
    expect(
      tanStackRoute(`export const ServerRoute = createServerFileRoute("/api/users").methods({
  async GET({ request }) { return json([]) },
  POST: async () => json({}),
})`),
    ).toEqual({ path: "/api/users", methods: ["GET", "POST"] });
    expect(
      tanStackRoute(`export const APIRoute = createAPIFileRoute("/api/users/$id")({
  GET: ({ params }) => json(params),
})`),
    ).toEqual({ path: "/api/users/*", methods: ["GET"] });
  });

  it("skips page routes and files that aren't routes", () => {
    expect(
      tanStackRoute(`export const Route = createFileRoute("/dashboard")({
  component: Dashboard,
  loader: async () => fetchThings(),
});`),
    ).toBeUndefined();
    expect(tanStackRoute(`export const GET = () => 1;`)).toBeUndefined();
    expect(
      tanStackRoute(`export const Route = createFileRoute("/api/empty")({ server: { handlers: {} } })`),
    ).toBeUndefined();
  });
});

describe("discoverTanStackRoutes", () => {
  const scratch = mkdtempSync(join(tmpdir(), "vr-tanstack-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  function write(relativePath: string, source: string): void {
    const file = join(scratch, relativePath);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, source);
  }

  it("finds the server routes under src/routes and leaves pages, ignored files and dependencies out", () => {
    write(
      "src/routes/api/notes.$id.ts",
      `export const Route = createFileRoute("/api/notes/$id")({ server: { handlers: { GET: get } } })`,
    );
    write(
      "src/routes/api/public/health.ts",
      `export const Route = createFileRoute("/api/public/health")({ server: { handlers: { GET: async () => ok() } } })`,
    );
    write("src/routes/index.tsx", `export const Route = createFileRoute("/")({ component: Home })`);
    write(
      "src/routes/-helpers.ts",
      `createFileRoute("/api/hidden")({ server: { handlers: { GET: x } } })`,
    );
    write(
      "src/routes/node_modules/pkg/index.ts",
      `createFileRoute("/api/dep")({ server: { handlers: { GET: x } } })`,
    );

    expect(discoverTanStackRoutes(scratch)).toEqual(
      expect.arrayContaining([
        { path: "/api/notes/*", methods: ["GET"], file: "src/routes/api/notes.$id.ts" },
        { path: "/api/public/health", methods: ["GET"], file: "src/routes/api/public/health.ts" },
      ]),
    );
    expect(discoverTanStackRoutes(scratch)).toHaveLength(2);
    // discoverApiRoutes includes them, sorted by path.
    expect(discoverApiRoutes(scratch).map((route) => route.path)).toEqual([
      "/api/notes/*",
      "/api/public/health",
    ]);
  });

  it("finds nothing in a folder with no routes folder", () => {
    expect(discoverTanStackRoutes(join(scratch, "missing"))).toEqual([]);
  });
});
