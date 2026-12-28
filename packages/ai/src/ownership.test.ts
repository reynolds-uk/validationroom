import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverAppFromSource } from "@validationroom/core";
import { bodyFields, draftAuth, draftOwnership } from "./ownership.js";

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function app(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-own-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries({ "package.json": "{}", ...files })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
const names = (source: string, method = "POST", path = "/api/notes") => bodyFields(source, method, path).map((field) => field.name);

describe("bodyFields", () => {
  it("reads a schema, with kinds, allowed values and what can be left out", () => {
    const source = `
      const Body = z.object({ title: z.string().min(1), count: z.number(), kind: z.enum(["a", "b"]), note: z.string().optional() });
      export async function POST(request) { const body = Body.parse(await request.json()); }`;
    expect(bodyFields(source, "POST", "/api/notes")).toEqual([
      { name: "title", kind: "text", optional: false },
      { name: "count", kind: "number", optional: false },
      { name: "kind", kind: "text", optional: false, value: "a" },
      { name: "note", kind: "text", optional: true },
    ]);
  });

  it("reads names taken from the body, in this handler only", () => {
    expect(names("export async function POST(req) { const { title, done = false } = await req.json(); }")).toEqual(["title", "done"]);
    expect(names("export async function POST(req) { const body = await req.json(); save(body.title, body.text); }")).toEqual(["title", "text"]);
    expect(names('app.post("/api/notes", (req) => { add(req.body.text) });\napp.post("/api/tags", (req) => { add(req.body.tag) });')).toEqual(["text"]);
    expect(names('app.get("/api/notes", (req) => { find(req.query.q) });')).toEqual([]);
  });
});

describe("draftAuth", () => {
  it("knows Better Auth's own routes, only with email and password on", () => {
    const pkg = JSON.stringify({ dependencies: { "better-auth": "1" } });
    const on = app({ "package.json": pkg, "src/lib/auth.ts": "betterAuth({ emailAndPassword: { enabled: true } })" });
    expect(draftAuth(discoverAppFromSource(on), on)).toMatchObject({ sign_in: "POST /api/auth/sign-in/email" });
    const off = app({ "package.json": pkg, "src/lib/auth.ts": "betterAuth({ socialProviders: {} })" });
    expect(draftAuth(discoverAppFromSource(off), off)).toBeUndefined();
  });

  it("reads the routes and field names of an app's own sign-in", () => {
    const dir = app({
      "server.js": `
        app.post("/api/register", (req) => { const { username, pass, displayName } = req.body; });
        app.post("/api/login", (req) => { const { username, pass } = req.body; });`,
    });
    expect(draftAuth(discoverAppFromSource(dir), dir)).toEqual({
      sign_up: "POST /api/register",
      sign_in: "POST /api/login",
      fields: { email: "username", password: "pass" },
      extra: { displayName: "ValidationRoom Test" },
    });
  });

  it("says nothing when an account can't be made by a request", () => {
    const dir = app({ "server.js": 'app.post("/api/login", login);' });
    expect(draftAuth(discoverAppFromSource(dir), dir)).toBeUndefined();
  });
});

describe("draftOwnership", () => {
  it("drafts a rule for each record made and read by its id, and never sends who owns it", () => {
    const dir = app({
      "package.json": JSON.stringify({ dependencies: { next: "16" } }),
      "app/api/notes/route.ts": "export async function POST(req) { const { title, amount, userId } = await req.json(); }",
      "app/api/notes/[id]/route.ts": "export async function GET() {}\nexport async function PUT() {}",
      "app/api/users/route.ts": "export async function POST() {}",
      "app/api/users/[id]/route.ts": "export async function GET() {}",
      "app/api/log/route.ts": "export async function POST() {}",
    });
    expect(draftOwnership(discoverAppFromSource(dir), dir)).toEqual([
      {
        id: "notes-belong-to-their-maker",
        plain: "Only the user who made a record with POST /api/notes can read or change it.",
        type: "ownership",
        create: "POST /api/notes",
        body: { title: "{marker}", amount: 1 },
        read: "GET /api/notes/{id}",
        change: "PUT /api/notes/{id}",
      },
    ]);
  });
});
