import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressIn, appCommand, portIn, startApp } from "./app-process.js";
import { fixPrompt, runMap, usuallyPublic, type MapPrompts } from "./map-command.js";
import { allowStart } from "./start-consent.js";
import { makeStyle } from "./style.js";

// The command on a small app: a server whose private route can be opened up,
// and a folder with the code that declares the routes.

const CODE = `
app.get("/api/invoices", list);
app.post("/api/invoices", add);
app.get("/api/health", ok);
`;

let server: Server;
let open: boolean;
let requests: string[];
let url: string;
const dirs: string[] = [];

beforeEach(async () => {
  open = false;
  requests = [];
  server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.setHeader("content-type", "application/json");
    if (request.url === "/api/health") {
      response.end('{"ok":true}');
    } else if (request.url === "/api/invoices") {
      response.statusCode = open ? 200 : 401;
      response.end(open ? '[{"id":1,"email":"private-value@example.test","total":5}]' : "{}");
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-map-cmd-"));
  dirs.push(dir);
  const all = { "package.json": JSON.stringify({ name: "shop", scripts: {} }), "server.js": CODE, ...files };
  for (const [name, text] of Object.entries(all)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

async function map(dir: string, args: string[] = [], prompts?: MapPrompts, env: Record<string, string> = {}) {
  const lines: string[] = [];
  const code = await runMap(["map", "--app-dir", dir, ...args], {
    env: { APP_URL: url, ...env },
    write: (line) => lines.push(line),
    style: makeStyle(false),
    ...(prompts === undefined ? {} : { prompts }),
  });
  return { code, text: lines.join("\n") };
}

const tickAll = (ways: string[]): MapPrompts => ({
  confirm: async () => false,
  tick: async (_question, choices) => choices.flatMap((choice, index) => (ways.some((way) => choice.startsWith(way)) ? [index] : [])),
});
const file = (dir: string): Record<string, Record<string, string>> =>
  JSON.parse(readFileSync(join(dir, "validationroom.map.json"), "utf-8"));

describe("addresses that are usually public", () => {
  const entry = (way: string) => ({ way, who: "a visitor" as const, state: "open" as const, detail: "answered with issuer" });

  it("are told apart by published convention, and nothing else is", () => {
    for (const way of ["GET /.well-known/oauth-authorization-server", "GET /robots.txt", "GET /sitemap.xml", "GET /site.webmanifest", "GET /llms.txt"]) {
      expect(usuallyPublic(way)).toBe(true);
    }
    for (const way of ["GET /openapi.json", "GET /api/users", "GET /.well-known", "GET /api/.well-known/x", "table manifest"]) {
      expect(usuallyPublic(way)).toBe(false);
    }
  });

  it("are never in what an agent is told to close without asking", () => {
    const lines = fixPrompt([entry("GET /.well-known/jwks.json"), entry("GET /api/users")]);
    expect(lines[0]).toBe("These answer a request with no session: GET /api/users.");
    expect(lines).toContain("Ask me before you close GET /.well-known/jwks.json.");
    expect(fixPrompt([entry("GET /.well-known/jwks.json")]).join(" ")).not.toContain("Answer 401");
  });
});

describe("validationroom map", () => {
  it("needs no contract, saves the answer, and shows one line changed when a route opens", async () => {
    const dir = folder();
    const first = await map(dir, [], tickAll(["GET /api/health"]));
    expect(first.code).toBe(0);
    expect(file(dir)["a visitor"]).toEqual({ "GET /api/health": "open on purpose", "GET /api/invoices": "closed" });

    open = true;
    const second = await map(dir);
    expect(second.code).toBe(1);
    expect(second.text).toContain("Opened up since the last map (1)");
    expect(second.text).toContain("GET /api/invoices  answered with 1 item: email, total, id. It was closed before");
    expect(second.text).toContain("Then run: npx validationroom map");
    // No value from an answer is shown or kept, and the file still says it should be closed.
    expect(second.text).not.toContain("private-value");
    expect(file(dir)["a visitor"]?.["GET /api/invoices"]).toBe("closed");

    open = false;
    expect((await map(dir)).code).toBe(0);
  });

  it("says when a route open on purpose gives a new field, until the person agrees to it", async () => {
    open = true;
    const dir = folder();
    await map(dir, [], tickAll(["GET /api/health", "GET /api/invoices"]));
    const path = join(dir, "validationroom.map.json");
    expect(file(dir)["what a visitor gets"]?.["GET /api/invoices"]).toBe("email, id, total");

    const narrower = readFileSync(path, "utf-8").replace("email, id, total", "id, total");
    writeFileSync(path, narrower);
    const checked = await map(dir, ["--check"]);
    expect(checked.code).toBe(0);
    expect(checked.text).toContain("GET /api/invoices  now also gives email");
    expect(checked.text).toContain("GET /api/invoices is open to anyone and now also gives email. Leave those out");
    expect(checked.text).not.toContain("private-value");
    const json = JSON.parse((await map(dir, ["--check", "--json"])).text) as { gives_more: unknown };
    expect(json.gives_more).toEqual([{ way: "GET /api/invoices", who: "a visitor", added: ["email"] }]);

    // Running it again, or ticking nothing, doesn't make it normal.
    await map(dir);
    await map(dir, [], tickAll([]));
    expect(readFileSync(path, "utf-8")).toBe(narrower);
    const agreed = await map(dir, [], tickAll(["GET /api/invoices"]));
    expect(agreed.text).not.toContain("Leave those out");
    expect(file(dir)["what a visitor gets"]?.["GET /api/invoices"]).toBe("email, id, total");
    open = false;
  });

  it("asks again when nothing was ticked, and takes no for an answer", async () => {
    const asked: string[] = [];
    const person = (back: boolean[], ticks: number[][]): MapPrompts => ({
      confirm: async (question) => (asked.push(question), back.shift() ?? false),
      tick: async (question) => (asked.push(question), ticks.shift()),
    });
    const dir = folder();
    const second = await map(dir, [], person([true], [[], [0]]));
    expect(second.code).toBe(0);
    expect(asked).toEqual([
      "Which of these are meant to be open to everyone? Tick only those.",
      "Nothing is ticked, which says it should be closed to strangers. Go back to the list?",
      "Press Space on each one that is meant to be open to everyone, then Enter.",
    ]);
    const meantIt = await map(folder(), [], person([false], [[]]));
    expect(meantIt.code).toBe(1);
    expect(meantIt.text).toContain("1 way in needs closing.");
  });

  it("tells an agent what the person answered in the form it couldn't see", async () => {
    const ask = async (ticked: number[] | undefined): Promise<{ text: string; dir: string }> => {
      open = true;
      const dir = folder();
      const lines: string[] = [];
      await runMap(["map", "--app-dir", dir], {
        env: { APP_URL: url },
        write: (line) => lines.push(line),
        style: makeStyle(false),
        agentLastLine: "Then call vr_map again.",
        prompts: { confirm: async () => false, tick: async () => ticked },
      });
      return { text: lines.join("\n"), dir };
    };
    const closed = await ask(undefined);
    expect(closed.text).toContain("closed it without answering");
    expect(closed.text).toContain("or the user's word that it's meant to be open");
    const none = await ask([]);
    expect(none.text).toContain("ticked none. Their answer is that all of them should be closed.");
    expect(Object.values(file(none.dir)["a visitor"] ?? {})).not.toContain("open on purpose");
    const all = await ask([0, 1]);
    expect(all.text).toContain("That is all of them.");
    expect(Object.values(file(all.dir)["a visitor"] ?? {})).toEqual(["open on purpose", "open on purpose"]);
    const one = await ask([0]);
    expect(one.text).toMatch(/and ticked: GET \/api\/\w+\. Their answer is that the others should be closed\./);
  });

  it("only ever sends GET", async () => {
    await map(folder());
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((request) => request.startsWith("GET "))).toBe(true);
  });

  it("asks nobody when nobody is there, and changes nothing with --check", async () => {
    const dir = folder();
    const result = await map(dir, ["--check"]);
    expect(result.code).toBe(1);
    expect(() => file(dir)).toThrow();
  });

  it("never asks what is meant to be open with --check or --json, even in a terminal", async () => {
    // Some coding agents run commands in a real terminal, and the answer isn't theirs to give.
    let asked = 0;
    const prompts: MapPrompts = {
      confirm: async () => (asked++, true),
      tick: async (_question, choices) => (asked++, choices.map((_, index) => index)),
    };
    for (const args of [["--check"], ["--json"], ["--check", "--json"]]) {
      expect((await map(folder(), args, prompts)).code).toBe(1);
    }
    expect(asked).toBe(0);
  });

  it("counts a route the contract lists as public as meant to be open", async () => {
    const dir = folder({ "validationroom.yaml": "x" });
    const code = await runMap(
      ["map", "--app-dir", dir],
      { env: { APP_URL: url }, write: () => undefined, style: makeStyle(false) },
      () => ({ routes: { public: ["GET /api/health"] }, rules: [] }) as never,
    );
    expect(code).toBe(0);
  });

  it("sends nothing when the app's settings point at a hosted database", async () => {
    const dir = folder({ ".env": "MONGODB_URI=mongodb+srv://u:p@c.abcde.mongodb.net/x\n" });
    const result = await map(dir);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Nothing was sent to the app");
    expect(requests).toEqual([]);
  });

  it("says a secret key in the code is one, without printing it", async () => {
    const key = `sk_live_${"a1".repeat(14)}`;
    const result = await map(folder({ "pay.js": `const k = "${key}";` }), [], tickAll(["GET /api/health"]));
    expect(result.code).toBe(1);
    expect(result.text).toContain("Stripe live secret key in pay.js:1");
    expect(result.text).not.toContain(key);
  });

  it("prints JSON an agent can read", async () => {
    const parsed = JSON.parse((await map(folder(), ["--json"])).text) as Record<string, unknown>;
    expect(parsed).toMatchObject({ ran: true, first_map: true, closed: 1, opened: [] });
  });

  it("starts the app itself only when the person has let it, and stops it again", async () => {
    const home = folder();
    const dir = folder({
      "package.json": JSON.stringify({ scripts: { dev: "node run.cjs" } }),
      "package-lock.json": "{}",
      "server.js": 'app.get("/api/invoices", list);',
      "run.cjs":
        'const s = require("http").createServer((q, r) => { r.statusCode = 401; r.end("{}"); }); s.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + s.address().port));',
    });
    const env = { HOME: home, XDG_CONFIG_HOME: home, APP_URL: "http://127.0.0.1:9" };
    expect((await map(dir, ["--check", "--json"], undefined, env)).text).toContain("not-running");
    allowStart(dir, true, env);
    const asked = JSON.parse((await map(dir, ["--check", "--json"], undefined, env)).text) as { ran: boolean; app: string; closed: number };
    expect(asked).toMatchObject({ ran: true, closed: 1 });
    await new Promise((resolve) => setTimeout(resolve, 800));
    await expect(fetch(asked.app)).rejects.toThrow();
  }, 30_000);

  it("says how to go on when nothing answers and nobody can be asked", async () => {
    const result = await map(folder(), [], undefined, { APP_URL: "http://127.0.0.1:9" });
    expect(result.code).toBe(2);
    expect(result.text).toContain("Nothing answers at http://127.0.0.1:9");
  });
});

describe("starting the app", () => {
  it("finds the address a dev server prints", () => {
    expect(addressIn("  \u001b[32m➜\u001b[39m  Local:   http://localhost:\u001b[1m5173\u001b[22m/")).toBe("http://localhost:5173");
    expect(addressIn("Listening on http://0.0.0.0:8080")).toBe("http://127.0.0.1:8080");
    expect(addressIn("Docs at https://example.com:443")).toBeUndefined();
  });

  it("reads a port when that is all it prints, but not one another program has", () => {
    expect(portIn("Server running on port 4000")).toBe("4000");
    expect(portIn("listening, PORT=8080")).toBe("8080");
    expect(portIn("Port 3000 is in use, trying another one")).toBeUndefined();
  });

  it("uses the project's own script and package manager", () => {
    const dir = folder({ "package.json": JSON.stringify({ scripts: { dev: "vite" } }), "pnpm-lock.yaml": "" });
    expect(appCommand(dir)?.text).toBe("pnpm run dev");
    expect(appCommand(folder())).toBeUndefined();
  });

  it("starts it, waits for an answer and stops it", async () => {
    const dir = folder({
      "package.json": JSON.stringify({ scripts: { dev: "node run.cjs" } }),
      "package-lock.json": "{}",
      "run.cjs":
        'const s = require("http").createServer((q, r) => r.end("ok")); s.listen(0, "127.0.0.1", () => console.log("ready on http://127.0.0.1:" + s.address().port));',
    });
    const app = await startApp(dir);
    expect((await fetch(app.url)).status).toBe(200);
    app.stop();
    await new Promise((resolve) => setTimeout(resolve, 800));
    await expect(fetch(app.url)).rejects.toThrow();
  }, 30_000);

  it("finds an app that prints nothing where nobody was answering before", async () => {
    const port = (server.address() as AddressInfo).port;
    await new Promise((resolve) => server.close(resolve));
    const dir = folder({
      "package.json": JSON.stringify({ scripts: { dev: "node run.cjs" } }),
      "package-lock.json": "{}",
      "run.cjs": `require("http").createServer((q, r) => r.end("ok")).listen(${port}, "127.0.0.1");`,
    });
    const app = await startApp(dir, { silent: [url] });
    expect(app.url).toBe(url);
    app.stop();
    server.listen(0, "127.0.0.1");
  }, 30_000);

  it("gives the app's last words when it stops first", async () => {
    const dir = folder({
      "package.json": JSON.stringify({ scripts: { dev: "node run.cjs" } }),
      "package-lock.json": "{}",
      "run.cjs": 'console.error("DATABASE_URL is missing"); process.exit(1);',
    });
    await expect(startApp(dir)).rejects.toThrow(/DATABASE_URL is missing/);
  }, 30_000);
});
