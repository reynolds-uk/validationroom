import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverPages } from "./pages.js";
import { discoverApiRoutes } from "./routes.js";

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

/** What is read from an app that uses one framework, as "GET,POST /path" and the pages. */
function readApp(framework: string, files: Record<string, string>): { routes: string[]; pages: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "vr-framework-"));
  dirs.push(dir);
  const all = { "package.json": JSON.stringify({ devDependencies: { [framework]: "1" } }), ...files };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return {
    routes: discoverApiRoutes(dir).map((route) => `${route.methods.join(",")} ${route.path}`),
    pages: discoverPages(dir),
  };
}

const page = "export default function Page() { return null; }";
const loader = "export async function loader() { return []; }";

describe("routes kept in a framework's own files", () => {
  it("reads SvelteKit", () => {
    const files = {
      "src/routes/+page.svelte": "",
      "src/routes/+layout.svelte": "",
      "src/routes/(app)/orders/[id=integer]/+page.svelte": "",
      "src/routes/(app)/orders/[id=integer]/+page.server.ts": "export const load = () => ({});",
      "src/routes/api/people/+server.ts": "// export function DELETE() {}\nexport const GET: RequestHandler = () => json([]);\nexport async function POST() {}",
      "src/routes/api/[...rest]/+server.js": "export const fallback = () => new Response();",
    };
    expect(readApp("@sveltejs/kit", files)).toEqual({
      routes: ["GET,POST,PUT,PATCH,DELETE /api/*", "GET,POST /api/people"],
      pages: ["/", "/orders/*"],
    });
    expect(readApp("vite", files)).toEqual({ routes: [], pages: [] });
  });

  it("reads Nuxt, old folders and new", () => {
    expect(
      readApp("nuxt", {
        "server/api/people.get.ts": "",
        "server/api/people.post.ts": "",
        "server/api/orders/[id].ts": "export default defineEventHandler(() => 1)",
        "server/api/save.ts": "export default defineEventHandler(async (event) => { await readBody(event); })",
        "server/api/index.ts": "",
        "server/routes/feed.xml.ts": "",
        "server/middleware/auth.ts": "",
        "app/pages/index.vue": "",
        "app/pages/shop/[...slug].vue": "",
      }),
    ).toEqual({
      routes: ["GET /api", "GET /api/orders/*", "GET,POST /api/people", "POST /api/save", "GET /feed.xml"],
      pages: ["/", "/shop/*"],
    });
    expect(readApp("nuxt", { "app.vue": "" }).pages).toEqual(["/"]);
  });

  it("reads Astro", () => {
    expect(
      readApp("astro", {
        "src/pages/index.astro": "",
        "src/pages/blog/[slug].md": "",
        "src/pages/_draft.astro": "",
        "src/pages/api/people.ts": "export const GET = () => Response.json([]);",
        "src/pages/api/any.ts": "const ALL = () => new Response();\nexport { ALL };",
        "src/pages/api/_shared.ts": "export const GET = 1;",
      }),
    ).toEqual({ routes: ["GET,POST,PUT,PATCH,DELETE /api/any", "GET /api/people"], pages: ["/", "/blog/*"] });
  });

  it("reads React Router's routes.ts, with what is nested in it", () => {
    expect(
      readApp("@react-router/dev", {
        "app/routes.ts": `
          import { type RouteConfig, index, layout, prefix, route } from "@react-router/dev/routes";
          export default [
            index("routes/home.tsx"),
            // route("old", "routes/old.ts"),
            layout("routes/shell.tsx", [route("orders/:id", "./routes/order.tsx")]),
            route("account", "routes/account.tsx", [route("export", "routes/export.ts")]),
            ...prefix("api", [route("people", "routes/people.ts"), route("files/*", "routes/files.ts")]),
          ] satisfies RouteConfig;`,
        "app/routes/home.tsx": page,
        "app/routes/shell.tsx": page,
        "app/routes/order.tsx": page + loader,
        "app/routes/account.tsx": page,
        "app/routes/export.ts": loader,
        "app/routes/people.ts": `${loader}\nexport const action = async () => null;`,
        "app/routes/files.ts": loader,
        "app/routes/unlisted.ts": loader,
      }),
    ).toEqual({
      routes: ["GET /account/export", "GET /api/files/*", "GET,POST /api/people"],
      pages: ["/", "/account", "/orders/*"],
    });
  });

  it("reads Remix's file names", () => {
    expect(
      readApp("@remix-run/dev", {
        "app/routes/_index.tsx": page,
        "app/routes/_auth.login.tsx": page,
        "app/routes/orders_.$id.tsx": page,
        "app/routes/api.people.ts": loader,
        "app/routes/api.files.$.ts": loader,
        "app/routes/sitemap[.]xml.ts": loader,
        "app/routes/api.team/route.ts": loader,
        "app/routes/api.team/helper.ts": loader,
        "app/routes/deep/er/not.ts": loader,
      }),
    ).toEqual({
      routes: ["GET /api/files/*", "GET /api/people", "GET /api/team", "GET /sitemap.xml"],
      pages: ["/", "/login", "/orders/*"],
    });
  });

  it("reads NestJS controllers under the app's prefix", () => {
    expect(
      readApp("@nestjs/core", {
        "src/main.ts": `const app = await NestFactory.create(AppModule); app.setGlobalPrefix("api");`,
        "src/people/people.controller.ts": `
          @Controller('people')
          export class PeopleController {
            @Get() all() {}
            @Get(':id') one(@Param('id') id: string) {}
            @Post() add() {}
          }
          @Controller({ path: "teams" })
          export class TeamsController { @Get("list") list() {} }`,
        "src/app.controller.spec.ts": "@Controller('test') class T { @Get() x() {} }",
      }).routes,
    ).toEqual(["GET,POST /api/people", "GET /api/people/*", "GET /api/teams/list"]);
  });

  it("survives files it can't make sense of", () => {
    expect(readApp("@react-router/dev", { "app/routes.ts": 'export default [route("a", [route(((' })).toEqual({ routes: [], pages: [] });
    expect(readApp("@sveltejs/kit", {})).toEqual({ routes: [], pages: [] });
  });
});
