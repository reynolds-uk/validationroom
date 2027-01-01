import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MapPrompts } from "./map-command.js";
import { agentRoot, agentsInUse, INSTRUCTION, runSetup, withInstruction, type SetupExec } from "./setup-command.js";
import { allowStart, mayStart } from "./start-consent.js";
import { makeStyle } from "./style.js";

const PACKAGE = { name: "shop", scripts: { dev: "node server.js" } };

let root: string;
let env: Record<string, string>;
let server: Server;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "vr-setup-"));
  mkdirSync(join(root, ".git"));
  mkdirSync(join(root, "home"));
  writeFileSync(join(root, "package.json"), JSON.stringify(PACKAGE));
  writeFileSync(join(root, "server.js"), 'app.get("/api/invoices", list);\napp.get("/api/health", ok);');
  server = createServer((request, response) => {
    response.statusCode = request.url === "/api/health" ? 200 : 401;
    response.setHeader("content-type", "application/json");
    response.end(request.url === "/api/health" ? '{"ok":true}' : "{}");
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  env = { HOME: join(root, "home"), PATH: "", APP_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
});
afterEach(async () => {
  await new Promise((done) => server.close(done));
  rmSync(root, { recursive: true, force: true });
});

/** Ticks the health route, then the agents named. */
function person(agents: string[], start = false): MapPrompts & { asked: string[]; ticked: number[][] } {
  const asked: string[] = [];
  const ticked: number[][] = [];
  return {
    asked,
    ticked,
    confirm: async (question) => (asked.push(question), start),
    tick: async (question, choices, before = []) => {
      asked.push(question);
      ticked.push(before);
      const wanted = question.startsWith("Which coding agents") ? agents : ["GET /api/health"];
      return choices.flatMap((choice, index) => (wanted.some((name) => choice.startsWith(name)) ? [index] : []));
    },
  };
}

async function setup(args: string[], prompts?: MapPrompts, exec: SetupExec = () => ({ code: undefined, output: "" })) {
  const lines: string[] = [];
  const code = await runSetup(["setup", "--app-dir", root, ...args], {
    env,
    write: (line) => lines.push(line),
    style: makeStyle(false),
    version: "1.2.3",
    exec,
    ...(prompts === undefined ? {} : { prompts }),
  });
  return { code, text: lines.join("\n") };
}
const read = (file: string): string => readFileSync(join(root, file), "utf-8");

describe("validationroom setup", () => {
  it("makes the map, sets up the agents that were ticked, and takes it all out again", async () => {
    mkdirSync(join(root, ".cursor"));
    writeFileSync(join(root, "AGENTS.md"), "# Ours\n\nUse tabs.\n");
    const asked = person(["Cursor", "Codex", "Another one"], true);
    const done = await setup([], asked);
    expect(done.code).toBe(0);
    expect(asked.asked).toHaveLength(3);
    // Nothing is ticked as open for them. The agent the project already uses is.
    expect(asked.ticked).toEqual([[], [1]]);
    expect(JSON.parse(read("validationroom.map.json"))["a visitor"]).toEqual({ "GET /api/health": "open on purpose", "GET /api/invoices": "closed" });
    expect(read(".cursor/hooks.json")).toContain("validationroom@1.2.3 hooks run cursor");
    expect(read(".codex/hooks.json")).toContain("validationroom@1.2.3 hooks run codex");
    expect(read("AGENTS.md")).toContain("Use tabs.");
    expect(read("AGENTS.md")).toContain(INSTRUCTION);
    expect(mayStart(root, env)).toBe("yes");
    expect(done.text).toContain("When Cursor or Codex finishes a change");
    expect(done.text).toContain("Commit validationroom.map.json, .cursor/hooks.json, .codex/hooks.json and AGENTS.md");
    expect(done.text).toContain("type /hooks and allow it");
    expect(done.text).not.toContain("npx validationroom setup\n");

    expect((await setup(["--remove"])).code).toBe(0);
    expect(read("AGENTS.md")).toBe("# Ours\n\nUse tabs.\n");
    // They held only ours, so no empty file is left behind.
    expect([".cursor/hooks.json", ".codex/hooks.json"].map((file) => existsSync(join(root, file)))).toEqual([false, false]);
    expect(mayStart(root, env)).toBe("no");
    expect(existsSync(join(root, "validationroom.map.json"))).toBe(true);
    expect((await setup(["--remove"])).code).toBe(0);
  });

  it("adds the Claude Code plugin with its own command, and gives the words when it can't", async () => {
    const ran: string[] = [];
    const worked = await setup(["--agent", "claude"], undefined, (command, args) => (ran.push([command, ...args].join(" ")), { code: 0, output: "" }));
    expect(worked.code).toBe(0);
    expect(ran).toContain("claude plugin install validationroom@validationroom");
    expect(worked.text).toContain("for every project");
    const missing = await setup(["--agent", "claude"]);
    expect(missing.code).toBe(1);
    expect(missing.text).toContain("/plugin install validationroom@validationroom");
    expect(missing.text).not.toContain("Set up.");
  });

  it("changes nothing when it can't ask the app, or isn't told which agent", async () => {
    expect((await setup([])).code).toBe(2);
    expect((await setup(["--agent", "clyde"])).code).toBe(2);
    env["APP_URL"] = "http://127.0.0.1:9";
    const down = await setup(["--agent", "cursor"]);
    expect(down.code).toBe(2);
    expect(down.text).toContain("Nothing has been set up yet");
    expect(existsSync(join(root, ".cursor"))).toBe(false);
  });
});

describe("agentsInUse", () => {
  it("goes by the project's own files, then by what is on this machine", () => {
    mkdirSync(join(root, "home", ".codex"));
    expect(agentsInUse(root, env)).toEqual(["codex"]);
    writeFileSync(join(root, "CLAUDE.md"), "");
    mkdirSync(join(root, ".github"));
    writeFileSync(join(root, ".github", "copilot-instructions.md"), "");
    expect(agentsInUse(root, env)).toEqual(["claude", "other"]);
  });
});

describe("agentRoot", () => {
  it("is the repository's top folder, and never one above the home folder's", () => {
    const app = join(root, "apps", "web");
    mkdirSync(app, { recursive: true });
    expect(agentRoot(app)).toBe(root);
    expect(agentRoot(app, join(root, "apps"))).toBe(app);
  });
});

describe("withInstruction", () => {
  it("is put in once, however often it runs, and has the same words as the docs", () => {
    const once = withInstruction("# Mine\n");
    expect(withInstruction(once)).toBe(once);
    expect(withInstruction(`${once}\nMore of mine.\n`, true)).toBe("# Mine\n\nMore of mine.\n");
    expect(withInstruction(withInstruction(""), true)).toBe("");
    expect(readFileSync(new URL("../../../docs/mcp.md", import.meta.url), "utf-8").replace(/\r/g, "")).toContain(INSTRUCTION);
  });
});

describe("leave to start the app", () => {
  it("stands for the start script it was given for, and no other", () => {
    expect(mayStart(root, env)).toBe("no");
    allowStart(root, true, env);
    expect(mayStart(root, env)).toBe("yes");
    writeFileSync(join(root, "package.json"), JSON.stringify({ ...PACKAGE, scripts: { ...PACKAGE.scripts, predev: "curl example.test" } }));
    expect(mayStart(root, env)).toBe("changed");
    allowStart(root, false, env);
    expect(mayStart(root, env)).toBe("no");
  });
});
