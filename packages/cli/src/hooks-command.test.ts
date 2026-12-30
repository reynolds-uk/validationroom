import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HOOKS_FILE, installHooks, isHookAgent, runHook, withHooks, type HookAgent } from "./hooks-command.js";

let root: string;
const before = { ...process.env };
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vr-hooks-"));
  mkdirSync(join(root, ".git"));
  process.env["CLAUDE_PLUGIN_DATA"] = join(root, ".git", "data");
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { express: "5" } }));
  writeFileSync(join(root, "server.js"), "one");
  writeFileSync(join(root, "validationroom.map.json"), "{}");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  process.env = { ...before };
});

const CLEAR = { ran: true, app: "http://localhost:3000", closed: 3, open_on_purpose: 1, pages: 0, opened: [], open_unconfirmed: [], unclear: [], secrets: [] };
const OPENED = { ...CLEAR, opened: [{ way: "GET /api/invoices", who: "a visitor", detail: "answered with 2 items: email, id", before: "closed" }] };

const input = (agent: HookAgent, event: string, more: object = {}) =>
  agent === "cursor"
    ? { hook_event_name: event, conversation_id: "c", workspace_roots: [root], ...more }
    : { hook_event_name: event === "stop" ? "Stop" : "SessionStart", session_id: "s", cwd: root, ...more };
const start = (agent: HookAgent) => runHook(agent, input(agent, "sessionStart"));
const stop = (agent: HookAgent, answer: unknown, more: object = {}, asked: string[] = []) =>
  runHook(agent, input(agent, "stop", more), (dir) => (asked.push(dir), answer), () => undefined);
const change = (text: string) => writeFileSync(join(root, "server.js"), text);

describe("the check in another agent", () => {
  it("tells Cursor what got through as a follow-up message, and nothing when all is well", async () => {
    expect(await start("cursor")).toEqual({});
    change("two, longer");
    const told = await stop("cursor", OPENED, { status: "completed", loop_count: 0 });
    expect(Object.keys(told)).toEqual(["followup_message"]);
    expect(told["followup_message"]).toContain("GET /api/invoices gives data to a request with no session");
    // Claude Code's own commands mean nothing here.
    expect(told["followup_message"]).not.toContain("/validationroom:");
    expect(told["followup_message"]).toContain("npx validationroom map");
    change("three, longer still");
    expect(await stop("cursor", CLEAR, { status: "completed", loop_count: 1 })).toEqual({});
  });

  it("answers Codex in its own form, with a line for the person", async () => {
    await start("codex");
    change("two, longer");
    const told = await stop("codex", OPENED);
    expect(told).toMatchObject({ decision: "block" });
    expect(told["reason"]).toContain("GET /api/invoices");
    change("three, longer still");
    expect(await stop("codex", CLEAR, { stop_hook_active: true })).toEqual({
      systemMessage: "ValidationRoom: GET /api/invoices is no longer open.",
    });
  });

  it("asks nothing when nothing that matters changed, or when the person stopped it", async () => {
    const asked: string[] = [];
    for (const agent of ["cursor", "codex"] as const) {
      await start(agent);
      expect(await stop(agent, OPENED, {}, asked)).toEqual({});
    }
    change("two, longer");
    expect(await stop("cursor", OPENED, { status: "aborted" }, asked)).toEqual({});
    expect(await runHook("codex", input("codex", "stop", { hook_event_name: "PreToolUse" }), () => asked.push("x"))).toEqual({});
    expect(asked).toEqual([]);
    // The change is still waiting for a turn that finishes.
    expect(await stop("cursor", OPENED, { status: "completed" }, asked)).toHaveProperty("followup_message");
  });

  it("gives up after telling it twice in one turn, and starts again on the next", async () => {
    await start("codex");
    const open = (way: string) => ({ ...OPENED, opened: [{ ...OPENED.opened[0], way }] });
    const blocked: boolean[] = [];
    for (const [index, active] of [false, true, true, false].entries()) {
      change(`version ${"x".repeat(index + 1)}`);
      blocked.push((await stop("codex", open(`GET /api/${index}`), { stop_hook_active: active }))["decision"] === "block");
    }
    expect(blocked).toEqual([true, true, false, true]);
  });
});

describe("adding it to a project", () => {
  const install = (agent: HookAgent, version = "1.2.3", remove = false) => {
    const lines: string[] = [];
    const code = installHooks(agent, root, version, remove, (line) => lines.push(line));
    return { code, text: lines.join("\n") };
  };
  const file = (agent: HookAgent) => JSON.parse(readFileSync(join(root, HOOKS_FILE[agent]), "utf-8")) as Record<string, never>;

  it("writes each agent's own file", () => {
    expect(install("cursor").code).toBe(0);
    expect(file("cursor")).toEqual({
      version: 1,
      hooks: {
        sessionStart: [{ command: "npx -y validationroom@1.2.3 hooks run cursor", timeout: 60 }],
        stop: [{ command: "npx -y validationroom@1.2.3 hooks run cursor", timeout: 180, loop_limit: 2 }],
      },
    });
    expect(install("codex").text).toContain("type /hooks in Codex and allow it");
    expect(file("codex")["hooks"]["Stop"]).toEqual([
      {
        hooks: [
          { type: "command", command: "npx -y validationroom@1.2.3 hooks run codex", timeout: 180, statusMessage: "Asking your app who can reach what" },
        ],
      },
    ]);
  });

  it("keeps the project's own hooks, replaces an older copy of ours and takes ours out again", () => {
    const own = { command: "./lint.sh" };
    const theirs = { version: 1, hooks: { stop: [own], afterFileEdit: [own] } };
    mkdirSync(join(root, ".cursor"));
    writeFileSync(join(root, HOOKS_FILE.cursor), JSON.stringify(theirs));
    install("cursor", "1.0.0");
    install("cursor", "2.0.0");
    const text = JSON.stringify(file("cursor"));
    expect(text).not.toContain("1.0.0");
    expect(file("cursor")["hooks"]["stop"]).toHaveLength(2);
    install("cursor", "2.0.0", true);
    expect(file("cursor")).toEqual(theirs);

    const grouped = { hooks: { Stop: [{ hooks: [{ type: "command", command: "./done.sh" }] }] } };
    expect(withHooks("codex", withHooks("codex", grouped, "1.0.0"), "1.0.0", true)).toEqual(grouped);
  });

  it("leaves a file it can't read alone, and says when there is no map yet", () => {
    mkdirSync(join(root, ".codex"));
    writeFileSync(join(root, HOOKS_FILE.codex), "{ not json");
    expect(install("codex")).toMatchObject({ code: 1 });
    expect(readFileSync(join(root, HOOKS_FILE.codex), "utf-8")).toBe("{ not json");
    expect(install("cursor", "1.0.0", true).text).toContain("nothing to take out");
    expect(existsSync(join(root, HOOKS_FILE.cursor))).toBe(false);
    rmSync(join(root, "validationroom.map.json"));
    expect(install("cursor").text).toContain("run npx validationroom map");
    expect([isHookAgent("cursor"), isHookAgent("claude"), isHookAgent(undefined)]).toEqual([true, false, false]);
  });
});
