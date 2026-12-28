import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOnly, discoverExpressRoutes, expressRoutesIn } from "./express-routes.js";
import { discoverApiRoutes } from "./routes.js";

describe("expressRoutesIn", () => {
  it("reads app and router calls and turns :id into *", () => {
    const routes = expressRoutesIn(`
      app.get("/api/notes", list);
      app.post('/api/notes', create);
      router.delete("/api/notes/:id", remove);
      userRouter.put("/api/users/:id/photo", put);
    `);
    expect(routes).toEqual([
      { path: "/api/notes", methods: ["GET", "POST"] },
      { path: "/api/notes/*", methods: ["DELETE"] },
      { path: "/api/users/*/photo", methods: ["PUT"] },
    ]);
  });

  it("takes app.all as every common method", () => {
    expect(expressRoutesIn(`app.all("/hook", h)`)).toEqual([
      { path: "/hook", methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
    ]);
  });

  it("skips commented-out routes", () => {
    const routes = expressRoutesIn(`
      // app.get("/old", h)
      /* app.post("/older", h)
         app.get("/oldest", h) */
      app.get("/kept", h)
    `);
    expect(routes.map((route) => route.path)).toEqual(["/kept"]);
  });

  it("skips routes inside template strings that hold page text or run-time values", () => {
    const routes = expressRoutesIn(
      [
        "const page = `",
        '  app.get("/in-a-page", h)',
        "`;",
        'app.get(`/with/${prefix}`, h);',
        "app.get(`/plain`, h);",
      ].join("\n"),
    );
    expect(routes.map((route) => route.path)).toEqual(["/plain"]);
  });

  it("does not take a client call such as api.get or axios.get for a route", () => {
    expect(expressRoutesIn(`api.get("/x"); axios.get("/y"); client.post("/z")`)).toEqual([]);
  });

  it("reads the methods tested inside a block for one path", () => {
    const routes = expressRoutesIn(`
      if (path === "/api/session") {
        if (method === "GET") { return show(); }
        if (method === "POST") { return signIn(); }
        if (method === "DELETE") { return signOut(); }
      }
      if (url.pathname === "/api/photo") {
        switch (req.method) { case "PUT": return put(); }
      }
      if (path === "/api/tag" && (method === "PATCH" || method === "DELETE")) return tag();
      if (path === "/api/plain") return plain();
      if (method === "DELETE") return no();
    `);
    expect(routes).toEqual([
      { path: "/api/session", methods: ["GET", "POST", "DELETE"] },
      { path: "/api/photo", methods: ["GET", "PUT"] },
      { path: "/api/tag", methods: ["GET", "PATCH", "DELETE"] },
      { path: "/api/plain", methods: ["GET", "POST"] },
    ]);
  });

  it("reads the methods tested inside the block for a matched path", () => {
    const routes = expressRoutesIn(String.raw`
      const one = path.match(/^\/api\/notes\/([^/]+)$/);
      if (one !== null) {
        if (method === "GET") { return read(one[1]); }
        if (method === "PATCH") { return change(one[1]); }
        if (method === "DELETE") { return remove(one[1]); }
      }
      if (method === "PUT") { return no(); }
    `);
    expect(routes).toEqual([{ path: "/api/notes/*", methods: ["GET", "PATCH", "DELETE"] }]);
  });

  it("reads a plain Node server that compares the method and the path", () => {
    const routes = expressRoutesIn(`
      if (req.method === "GET" && url.pathname === "/api/notes") {}
      if (url.pathname === "/api/notes" && req.method === "POST") {}
      if (req.method === "DELETE" && pathname === "/api/notes/all") {}
      if (url.pathname === "/login") {}
    `);
    expect(routes).toEqual([
      { path: "/api/notes", methods: ["GET", "POST"] },
      { path: "/api/notes/all", methods: ["DELETE"] },
      { path: "/login", methods: ["GET", "POST"] },
    ]);
  });
});

describe("codeOnly", () => {
  it("keeps line breaks and string text where they were", () => {
    const text = 'a // gone\nb "http://kept.example" /* x */ c';
    const out = codeOnly(text);
    expect(out.split("\n")).toHaveLength(2);
    expect(out).toContain("http://kept.example");
    expect(out).not.toContain("gone");
  });
});

describe("discoverExpressRoutes", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  function project(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "vr-express-"));
    dirs.push(dir);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  }

  it("reads server files, marks each route as found by pattern, and skips tests and dependencies", () => {
    const dir = project({
      "server.js": 'app.get("/api/a", h);',
      "src/b.ts": 'router.post("/api/b", h);',
      "src/b.test.ts": 'app.get("/not-this", h);',
      "node_modules/x/index.js": 'app.get("/nor-this", h);',
    });
    const routes = discoverExpressRoutes(dir);
    expect(routes.map((route) => route.path)).toEqual(["/api/a", "/api/b"]);
    expect(routes.every((route) => route.confidence === "pattern")).toBe(true);
    expect(routes[0]?.file).toBe("server.js");
  });

  it("joins the file-based routes without marking them as guesses", () => {
    const dir = project({
      "app/api/files/route.ts": "export async function GET() {}",
      "server.js": 'app.get("/api/a", h);',
    });
    const routes = discoverApiRoutes(dir);
    expect(routes.find((route) => route.path === "/api/files")?.confidence).toBeUndefined();
    expect(routes.find((route) => route.path === "/api/a")?.confidence).toBe("pattern");
  });
});

describe("a path matched by a regular expression", () => {
  const source = `
    const approvalOne = path.match(/^\\/api\\/approvals\\/([^/]+)$/);
    if (approvalOne && method === "POST") {}
    const jobStop = path.match(/^\\/api\\/jobs\\/([^/]+)\\/stop$/);
    if (jobStop && method === "POST") {}
    const jobOne = path.match(/^\\/api\\/jobs\\/([^/]+)$/);
    if (method === "GET" && jobOne) {}
    const one = path.match(/^\\/api\\/records\\/(\\d+)(\\/undo|\\/history)?$/);
    if (one) {
      if (!one[2] && method === "GET") {}
      if (one[2] === "/history" && method === "GET") {}
      if (one[2] === "/undo" && method === "POST") {}
    }
    const file = url.pathname.match(/^\\/files\\/([\\w-]+)$/);
    // const old = path.match(/^\\/api\\/old\\/(\\d+)$/);
    const loose = path.match(/^\\/any\\/(.+)$/);
    const cookie = header.match(/sid=([a-z]+)/);
  `;

  it("reads the path, an id as *, and the method tested beside the match", () => {
    const routes = Object.fromEntries(expressRoutesIn(source).map((route) => [route.path, route.methods]));
    expect(routes).toEqual({
      "/api/approvals/*": ["POST"],
      "/api/jobs/*/stop": ["POST"],
      "/api/jobs/*": ["GET"],
      "/api/records/*": ["GET"],
      "/api/records/*/history": ["GET"],
      "/api/records/*/undo": ["POST"],
      // No method beside it, so either could reach it.
      "/files/*": ["GET", "POST"],
    });
  });

  it("leaves alone a pattern that isn't plainly a path, a comment, and a match on something else", () => {
    const paths = expressRoutesIn(source).map((route) => route.path);
    expect(paths).not.toContain("/api/old/*");
    expect(paths.some((path) => path.startsWith("/any"))).toBe(false);
    expect(paths.some((path) => path.includes("sid"))).toBe(false);
  });
});
