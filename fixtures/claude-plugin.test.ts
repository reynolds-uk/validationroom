import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The Claude Code plugin's check. The first part tests what it decides, with
// the map's answer made up. The last part runs the hook as Claude Code does,
// against the built CLI and a running app, with VR_TRANSCRIPT=1 after a build.

const script = resolve("claude-plugin/scripts/check.mjs");
const json = (path: string) => JSON.parse(readFileSync(resolve(path), "utf-8")) as Record<string, never>;

interface Output {
  decision?: string;
  reason?: string;
  systemMessage?: string;
}
interface Server {
  folder?: string;
  started?: number;
  reloads: boolean;
}
type Ask = (dir: string) => unknown;
interface Check {
  handle: (input: unknown, ask?: Ask, look?: (url: string) => Server | undefined) => Output | undefined;
  serverAt: (url: string, run?: (command: string, args: string[]) => string) => Server | undefined;
  reloadsItself: (commands: string[]) => boolean;
  elapsed: (text: string) => number | undefined;
  matters: (path: string, text?: string) => boolean;
  findApps: (root: string) => { dir: string; mapped: boolean }[];
  appsTouched: (root: string, apps: { dir: string; mapped: boolean }[], changed: string[]) => { dir: string }[];
}
let check: Check;
let root: string;
const before = { ...process.env };

function put(name: string, text: string): void {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
}

beforeAll(async () => {
  check = (await import(pathToFileURL(script).href)) as Check;
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vr-plugin-"));
  mkdirSync(join(root, ".git"));
  process.env["CLAUDE_PLUGIN_DATA"] = mkdtempSync(join(tmpdir(), "vr-plugin-data-"));
  put("package.json", JSON.stringify({ dependencies: { express: "5" } }));
  put("server.js", "one");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(String(process.env["CLAUDE_PLUGIN_DATA"]), { recursive: true, force: true });
  process.env = { ...before };
});

const prompt = () => check.handle({ hook_event_name: "UserPromptSubmit", session_id: "s", cwd: root }, () => { throw new Error("asked"); });
const stop = (answer: unknown, asked: string[] = [], server?: Server) =>
  check.handle({ hook_event_name: "Stop", session_id: "s", cwd: root }, (dir) => {
    asked.push(dir);
    return answer;
  }, () => server);
const map = () => put("validationroom.map.json", "{}");

const CLEAR = { ran: true, app: "http://localhost:3000", closed: 3, open_on_purpose: 1, pages: 0, opened: [], open_unconfirmed: [], unclear: [], secrets: [] };
const OPENED = { ...CLEAR, opened: [{ way: "GET /api/invoices", who: "a visitor", detail: "answered with 2 items: email, id", before: "closed" }] };

describe("the versions", () => {
  it("runs the version it was released with, in the hook and the MCP server", () => {
    const { version } = json("packages/cli/package.json") as unknown as { version: string };
    expect((json("claude-plugin/.claude-plugin/plugin.json") as unknown as { version: string }).version).toBe(version);
    expect(readFileSync(resolve("claude-plugin/.mcp.json"), "utf-8")).toContain(`"validationroom@${version}"`);
  });
});

describe("what counts as a change", () => {
  it("looks at server code, migrations, pages and anything named for who gets in", () => {
    for (const path of ["src/lib/db.ts", "server.js", "supabase/migrations/1_a.sql", "app/admin/page.tsx", "src/routes/notes.tsx", "src/AuthGuard.tsx", "middleware.ts"]) {
      expect(check.matters(path, "export const x = 1;"), path).toBe(true);
    }
  });

  it("leaves out styles, tests and components that only show things", () => {
    expect(check.matters("src/Button.tsx", "export const Button = () => <button />;")).toBe(false);
    expect(check.matters("src/Save.tsx", '"use server"; export const save = 1;')).toBe(true);
    for (const path of ["app/globals.css", "README.md", "src/db.test.ts", "tests/api.ts"]) {
      expect(check.matters(path, ""), path).toBe(false);
    }
  });
});

describe("when it runs", () => {
  it("says nothing in a project that isn't a web app", () => {
    put("package.json", JSON.stringify({ dependencies: { lodash: "4" } }));
    prompt();
    put("server.js", "two, longer");
    expect(stop(CLEAR)).toBeUndefined();
  });

  it("asks the app only when something that matters changed", () => {
    map();
    prompt();
    const asked: string[] = [];
    expect(stop(CLEAR, asked)).toBeUndefined();
    put("style.css", "a{}");
    expect(stop(CLEAR, asked)).toBeUndefined();
    expect(asked).toEqual([]);
    put("server.js", "two, longer");
    expect(stop(CLEAR, asked)?.systemMessage).toBe("ValidationRoom: nothing opened up (3 closed, 1 open on purpose).");
    expect(stop(CLEAR, asked)).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it("offers the map once when there isn't one", () => {
    prompt();
    put("server.js", "two, longer");
    expect(stop(CLEAR)?.systemMessage).toContain("/validationroom:map");
    expect(stop(CLEAR)).toBeUndefined();
  });

  it("in a repository with several apps, asks the one that changed, and all of them for a shared file", () => {
    for (const app of ["apps/web", "apps/api"]) {
      put(`${app}/package.json`, JSON.stringify({ dependencies: { next: "16" } }));
      put(`${app}/validationroom.map.json`, "{}");
    }
    const apps = check.findApps(root);
    expect(check.appsTouched(root, apps, ["apps/web/app/page.tsx"]).map((app) => app.dir)).toEqual([join(root, "apps/web")]);
    put("package.json", "{}");
    expect(check.appsTouched(root, check.findApps(root), ["packages/db/index.ts"])).toHaveLength(2);
  });
});

describe("what it says", () => {
  const change = (text: string) => put("server.js", text);

  it("stops Claude with the request that got through, then lets it finish once it's closed", () => {
    map();
    prompt();
    change("opened it");
    const stopped = stop(OPENED);
    expect(stopped?.decision).toBe("block");
    expect(stopped?.reason).toContain("GET /api/invoices gives data to a request with no session: answered with 2 items: email, id. It was closed before.");
    expect(stopped?.reason).toContain("Don't edit validationroom.map.json");
    change("closed it again");
    const after = stop(CLEAR);
    expect(after?.decision).toBeUndefined();
    expect(after?.systemMessage).toContain("GET /api/invoices is no longer open.");
  });

  it("lets Claude finish when it leaves the route open and changes nothing more", () => {
    map();
    prompt();
    change("opened it");
    expect(stop(OPENED)?.decision).toBe("block");
    expect(stop(OPENED)).toBeUndefined();
  });

  it("never stops Claude more than twice in a turn, or about the same thing three times", () => {
    map();
    prompt();
    const decisions = [1, 2, 3, 4].map((n) => {
      change("x".repeat(n * 10));
      return stop(OPENED);
    });
    expect(decisions.map((item) => item?.decision)).toEqual(["block", "block", undefined, undefined]);
    expect(decisions[2]?.systemMessage).toContain("nobody has said it should be: GET /api/invoices");
    prompt();
    change("another turn, another change");
    expect(stop(OPENED)?.decision).toBeUndefined();
  });

  it("says when a route open on purpose gives more, and doesn't stop Claude for it", () => {
    map();
    prompt();
    change("another field");
    const result = stop({ ...CLEAR, gives_more: [{ way: "GET /api/people", who: "a visitor", added: ["email", "phone"] }] });
    expect(result?.decision).toBeUndefined();
    expect(result?.systemMessage).toContain("GET /api/people is open on purpose and now also gives email, phone. If that's right, confirm with /validationroom:map.");
  });

  it("stops Claude for a new open route once, and only names one that was already open in the map", () => {
    map();
    prompt();
    const fresh = { way: "GET /api/new", who: "a visitor", detail: "answered with id" };
    change("a new route");
    expect(stop({ ...CLEAR, open_unconfirmed: [fresh] })?.reason).toContain("It is new, and nobody has said it should be open.");
    change("a new route, again");
    expect(stop({ ...CLEAR, open_unconfirmed: [fresh] })?.decision).toBeUndefined();
    change("something else entirely");
    const old = stop({ ...CLEAR, open_unconfirmed: [{ ...fresh, way: "GET /api/old", before: "open" }] });
    expect(old?.decision).toBeUndefined();
    expect(old?.systemMessage).toContain(
      "Still open from before, and you haven't said it should be: GET /api/old.",
    );
  });

  it("says a change wasn't tested once, and tests it when the app is running", () => {
    map();
    prompt();
    change("opened it");
    const off = { ran: false, why: "not-running", reason: "Nothing answers at http://localhost:3000." };
    expect(stop(off)?.systemMessage).toContain("the app isn't running, so this change wasn't tested");
    expect(stop(off)).toBeUndefined();
    expect(stop(OPENED)?.decision).toBe("block");
  });

  it("doesn't pass a change the app isn't running yet, asks Claude once to restart it, then checks it", () => {
    map();
    prompt();
    change("a change the running app hasn't seen");
    const old: Server = { folder: root, started: Date.now() - 60_000, reloads: false };
    const first = stop(CLEAR, [], old);
    expect(first?.decision).toBe("block");
    expect(first?.reason).toContain("still running the old code");
    const second = stop(CLEAR, [], old);
    expect(second?.decision).toBeUndefined();
    expect(second?.systemMessage).toContain("not tested. The app at http://localhost:3000 was started before this change");
    const restarted: Server = { ...old, started: Date.now() + 5_000 };
    expect(stop(CLEAR, [], restarted)?.systemMessage).toContain("nothing opened up");
  });

  it("trusts an app that reloads itself, and still reports what is open in one that doesn't", () => {
    map();
    prompt();
    change("a change");
    expect(stop(CLEAR, [], { folder: root, started: 1, reloads: true })?.systemMessage).toContain("nothing opened up");
    change("another change");
    expect(stop(OPENED, [], { folder: root, started: 1, reloads: false })?.reason).toContain("GET /api/invoices gives data");
  });

  it("doesn't take the answer of another project's app", () => {
    map();
    prompt();
    change("a change");
    const other = mkdtempSync(join(tmpdir(), "vr-other-"));
    writeFileSync(join(other, "package.json"), "{}");
    const said = stop(OPENED, [], { folder: other, started: 1, reloads: true });
    expect(said?.decision).toBeUndefined();
    expect(said?.systemMessage).toContain(`runs from ${other}, not from this project`);
    rmSync(other, { recursive: true, force: true });
  });

  it("reads who is answering from lsof and ps", () => {
    const run = (command: string, args: string[]): string =>
      command === "lsof"
        ? args.includes("cwd")
          ? "p42\nfcwd\nn/home/me/shop\n"
          : "p42\nf20\n"
        : args.includes("42")
          ? "   41 01:05 node /home/me/shop/server.js\n"
          : "    1 01:06 npm run dev\n";
    const server = check.serverAt("http://localhost:3000", run);
    expect(server?.folder).toBe("/home/me/shop");
    expect(server?.reloads).toBe(false);
    expect(Math.round((Date.now() - (server?.started ?? 0)) / 1000)).toBe(65);
    expect(check.serverAt("http://localhost:3000", () => "")).toBeUndefined();
    expect(check.elapsed("2-03:04:05")).toBe(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000);
    expect(check.reloadsItself(["node /x/node_modules/.bin/vite --port 1", "npm run dev"])).toBe(true);
    expect(check.reloadsItself(["next-server (v16.0.0)", "node .bin/next dev"])).toBe(true);
    expect(check.reloadsItself(["next-server (v16.0.0)", "node .bin/next start"])).toBe(false);
    expect(check.reloadsItself(["node --watch server.js"])).toBe(true);
    expect(check.reloadsItself(["node /home/next/server.js"])).toBe(false);
  });

  it("doesn't pass a result where no answer was clear", () => {
    map();
    prompt();
    change("x y z");
    const unclear = [{ way: "GET /api/a", who: "a visitor", detail: "not found (404)" }];
    expect(stop({ ...CLEAR, closed: 0, open_on_purpose: 0, unclear })?.systemMessage).toContain("not tested");
  });

  it("names a secret key only when the file that holds it changed", () => {
    map();
    prompt();
    change("a key");
    const secrets = [
      { kind: "Stripe live secret key", file: "server.js", line: 1, place: "source" },
      { kind: "Stripe live secret key", file: "old.js", line: 1, place: "source" },
    ];
    const reason = stop({ ...CLEAR, secrets })?.reason ?? "";
    expect(reason).toContain("server.js:1");
    expect(reason).not.toContain("old.js");
  });
});

describe.skipIf(process.env["VR_TRANSCRIPT"] !== "1")("the hook as Claude Code runs it", () => {
  let server: ChildProcess | undefined;
  afterEach(() => server?.kill());

  it("stops a change that opens a route, and passes the fix", async () => {
    const app = (guarded: boolean) => `const http = require("http");
const app = { get() {} };
app.get("/api/invoices", 0);
app.get("/api/health", 0);
http.createServer((req, res) => {
  if (req.url === "/api/health") return res.end('{"ok":true}');
  if (req.url === "/api/invoices") {
    ${guarded ? "res.statusCode = 401; return res.end('{}');" : `return res.end('[{"id":1,"email":"value-not-to-show"}]');`}
  }
  res.statusCode = 404; res.end();
}).listen(Number(process.env.PORT), "127.0.0.1", () => console.log("up"));
`;
    const port = 41_873;
    const run = async (guarded: boolean): Promise<void> => {
      if (server !== undefined) {
        const gone = new Promise((done) => server?.once("exit", done));
        server.kill();
        await gone;
      }
      put("server.js", app(guarded));
      server = spawn(process.execPath, ["server.js"], { cwd: root, env: { ...process.env, PORT: String(port) } });
      await new Promise((done) => server?.stdout?.once("data", done));
    };
    const hook = (event: string): Output | undefined => {
      const said = execFileSync(process.execPath, [script], {
        input: JSON.stringify({ hook_event_name: event, session_id: "live", cwd: root, stop_hook_active: false }),
        env: { ...process.env, VALIDATIONROOM_CLI: resolve("packages/cli/dist/cli.js"), HOME: root },
        encoding: "utf-8",
      });
      return said.length === 0 ? undefined : (JSON.parse(said) as Output);
    };
    // The port is only in the project's own file: nobody passes the address.
    put(".env", `PORT=${port}\n`);
    put("validationroom.map.json", JSON.stringify({ "a visitor": { "GET /api/health": "open on purpose", "GET /api/invoices": "closed" } }));

    await run(true);
    expect(hook("UserPromptSubmit")).toBeUndefined();
    expect(hook("Stop")).toBeUndefined();

    // The code changes and the app isn't restarted: that can't look like a pass.
    if (check.serverAt(`http://localhost:${port}`) !== undefined) {
      await new Promise((done) => setTimeout(done, 3000));
      put("server.js", app(false));
      expect(hook("Stop")?.reason).toContain("still running the old code");
    }

    await run(false);
    const stopped = hook("Stop");
    expect(stopped?.decision).toBe("block");
    expect(stopped?.reason).toContain("GET /api/invoices gives data to a request with no session: answered with 1 item: email, id. It was closed before.");
    expect(stopped?.reason).not.toContain("value-not-to-show");

    await run(true);
    const passed = hook("Stop");
    expect(passed?.decision).toBeUndefined();
    expect(passed?.systemMessage).toContain("GET /api/invoices is no longer open.");
  }, 90_000);
});
