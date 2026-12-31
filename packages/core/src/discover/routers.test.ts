import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOnly, discoverExpressRoutes, expressRoutesIn } from "./express-routes.js";

// Each layout here was found in a public project or its framework's own starter.

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

/** The GET routes read from an app made of these files. */
function gets(files: Record<string, string>): string[] {
  const dir = mkdtempSync(join(tmpdir(), "vr-routers-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return discoverExpressRoutes(dir)
    .filter((route) => route.methods.includes("GET"))
    .map((route) => route.path)
    .sort();
}

describe("routers mounted from other files", () => {
  it("reads a Hono app in .tsx files outside src, with routers of any name", () => {
    expect(
      gets({
        "app/src/web.tsx": `
          import { Hono } from 'hono';
          import { mcp, v1 } from './api.js';
          export function build(env: Env): Hono<Vars> {
            const app = new Hono<Vars>();
            app.route('/v1', v1);
            app.route('/mcp', mcp);
            app.get('/signin', (c) => c.html(<p>Don't share this</p>));
            return app;
          }`,
        "app/src/api.ts": `
          export const v1 = new Hono<Vars>();
          v1.get('/updates/:ask', show);
          export const mcp = new Hono<Vars>();
          mcp.get('/', talk);
          other.get('/not-ours', x);`,
      }),
    ).toEqual(["/mcp", "/signin", "/v1/updates/*"]);
  });

  it("follows Express routers through require, a list of routes and a second prefix", () => {
    expect(
      gets({
        "src/app.js": "const express = require('express'); const routes = require('./routes/v1'); const app = express();\napp.use('/v1', limiter);\napp.use('/v1', routes);\n",
        "src/routes/v1/index.js": `
          const express = require('express');
          const userRoute = require('./user.route');
          const router = express.Router();
          const all = [{ path: '/users', route: userRoute }];
          all.forEach((route) => { router.use(route.path, route.route); });
          module.exports = router;`,
        "src/routes/v1/user.route.js": `
          const router = require('express').Router();
          router.route('/').post(auth('manage'), validate(x.create), c.create).get(auth('get'), c.list);
          router.route('/:userId').get(c.one);
          module.exports = router;`,
      }),
    ).toEqual(["/v1/users", "/v1/users/*"]);
  });

  it("follows routers exported with no name, files handed the app, and a prefix kept in the settings", () => {
    expect(
      gets({
        "src/main.ts": "import routes from './routes';\nimport legacy from './legacy';\nconst app = express();\napp.use(routes);\napp.use(config.api.prefix, legacy());\n",
        "src/routes/index.ts": "import tags from './tags';\nconst api = Router().use(tags);\nexport default Router().use('/api', api);\n",
        "src/routes/tags.ts": "const router = Router();\nrouter.get('/tags', list);\nexport default router;\n",
        "src/legacy/index.ts": "import user from './user';\nexport default () => {\n  const app = Router();\n  user(app);\n  return app;\n};\n",
        "src/legacy/user.ts": "const route = Router();\nexport default (app: Router) => {\n  app.use('/users', route);\n  route.get('/me', me);\n};\n",
        "src/config.ts": "export default { api: { prefix: '/old' } };\n",
      }),
    ).toEqual(["/api/tags", "/old/users/me"]);
  });

  it("reads Fastify plugins, its autoload folders and its route objects", () => {
    expect(
      gets({
        "src/app.ts": `
          import autoload from '@fastify/autoload';
          import users from './users.js';
          export default async function app(fastify: FastifyInstance) {
            fastify.register(autoload, { dir: path.join(import.meta.dirname, 'routes'), options: {} });
            fastify.register(users, { prefix: '/users' });
            fastify.route({ method: ['GET', 'HEAD'], url: '/status', handler });
          }`,
        "src/users.ts": "export default async function (fastify) {\n  fastify.get('/:id', { schema }, one);\n}\n",
        "src/routes/home.ts": "const plugin = async (fastify) => { fastify.get('/', hello); };\nexport default plugin;\n",
        "src/routes/api/tasks/index.ts": "export default async (fastify) => { fastify.get('/', { schema: { a: [1] } }, list); };\n",
        "src/routes/api/_org/index.ts": "export default async (fastify) => { fastify.get('/people', list); };\n",
      }),
    ).toEqual(["/", "/api/*/people", "/api/tasks", "/status", "/users/*"]);
  });

  it("reads chains, basePath and Koa's prefix, and survives routers that mount each other", () => {
    expect(
      gets({
        "src/index.ts": `
          const api = new Hono().basePath('/api').get('/a', (c) => c.text("a)")).get('/b', h);
          const books = new Router({ prefix: '/books' });
          books.get('/:id', h);
          koa.use(books.routes());
          const one = Router(); const two = Router();
          one.use('/two', two); two.use('/one', one);
          two.get('/x', h);`,
      }),
    ).toEqual(["/api/a", "/api/b", "/books/*", "/one/two/x"]);
  });

  it("doesn't take a page's own code, another app in the repository or an API client for a route", () => {
    expect(
      gets({
        "src/nav.tsx": 'if (pathname === "/settings") return <b/>; api.get("/people");',
        "app/nav.ts": 'const on = pathname === "/billing";',
        "apps/other/server.js": 'app.get("/other", h);',
        "test/server.test.ts": 'app.get("/tested", h);',
        "tests/helper.ts": 'app.get("/helped", h);',
      }),
    ).toEqual([]);
  });
});

describe("codeOnly", () => {
  it("doesn't take a quote inside a regular expression for the start of a string", () => {
    const code = "const clean = text.replace(/[`'\"]/g, '');\napp.get('/after', h);\nconst half = a / b;";
    expect(codeOnly(code)).toBe(code);
    expect(expressRoutesIn(code)).toEqual([{ path: "/after", methods: ["GET"] }]);
  });
});

describe("a file that isn't what it seems", () => {
  it.each([
    ["calls that never close", "app.get('/a',"],
    ["mounts that never close", "app .use("],
    ["one long word", "aRouter"],
    ["a list that never ends", "router.use(r.p,r.q);{p:'/a'}"],
    ["patterns that never close", "=/a["],
  ])("reads %s without keeping anybody waiting", (_, part) => {
    const started = performance.now();
    expressRoutesIn(part.repeat(Math.floor(390_000 / part.length)));
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
