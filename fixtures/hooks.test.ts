import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The hooks for Cursor and Codex as those agents run them: the built CLI, an
// event on stdin and JSON back, against a running app that has just lost its
// sign-in check. Runs with VR_TRANSCRIPT=1 after a build.

const cli = resolve("packages/cli/dist/cli.js");

describe.skipIf(process.env["VR_TRANSCRIPT"] !== "1")("the built hooks", () => {
  for (const agent of ["cursor", "codex"]) {
    it(`tells ${agent} which request got through`, async () => {
      const app = mkdtempSync(join(tmpdir(), "vr-hook-app-"));
      const port = agent === "cursor" ? 3417 : 3418;
      const env = { ...process.env, HOME: join(app, ".home"), PORT: String(port), LEAVE_NOTES_OPEN: "1" };
      mkdirSync(env.HOME);
      cpSync(resolve("examples/release-gate"), app, { recursive: true });
      mkdirSync(join(app, ".git"));
      const run = (input: object | string) => {
        const done = spawnSync(process.execPath, [cli, "hooks", "run", agent], {
          cwd: app,
          env: { ...env, APP_URL: `http://127.0.0.1:${port}` },
          input: typeof input === "string" ? input : JSON.stringify(input),
          encoding: "utf-8",
        });
        expect(done.status).toBe(0);
        return JSON.parse(done.stdout) as { followup_message?: string; reason?: string };
      };
      const event = (name: string) =>
        agent === "cursor"
          ? { hook_event_name: name, conversation_id: "c", workspace_roots: [app], status: "completed", loop_count: 0 }
          : { hook_event_name: name === "stop" ? "Stop" : "SessionStart", session_id: "s", cwd: app };
      expect(run("not json")).toEqual({});
      expect(run(event("sessionStart"))).toEqual({});
      writeFileSync(join(app, "server.js"), `${readFileSync(join(app, "server.js"), "utf-8")}\n// changed\n`);
      const server = spawn(process.execPath, ["server.js"], { cwd: app, env, stdio: "ignore" });
      try {
        await new Promise((wait) => setTimeout(wait, 2500));
        const told = run(event("stop"));
        expect(agent === "cursor" ? told.followup_message : told.reason).toContain("GET /api/notes gives data to a request with no session");
      } finally {
        server.kill("SIGTERM");
        rmSync(app, { recursive: true, force: true });
      }
    }, 60_000);
  }
});
