import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// The real CLI on fixtures/app-auth: a notes app with its own sign-in and no
// Supabase. Two made-up users are signed in through the app's own sign-up and
// sign-in. As written, one user can't reach another's note. With the owner
// check forgotten on one step, that step is the failure. With sign-in asking
// for a confirmed email, the rule is not tested and says why, never held.
// Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "fixtures", "app-auth");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port")),
      );
    });
  });
}

interface Run {
  code: number;
  text: string;
  receipt: string;
  report: string;
  result: (rule: string) => { outcome: string; detail?: string; reason?: string } | undefined;
}

describe.skipIf(!enabled)("an app with its own sign-in and no Supabase", () => {
  let child: ChildProcess | undefined;
  const dirs: string[] = [];

  afterEach(() => {
    child?.kill("SIGTERM");
    child = undefined;
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  async function run(env: Record<string, string>, settings: Record<string, string> = {}): Promise<Run> {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(appDir, "server.js")], {
      env: { ...process.env, PORT: String(port), ...env },
      stdio: "ignore",
    });
    let up = false;
    for (let attempt = 0; attempt < 30 && !up; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        up = (await fetch(`${url}/api/health`)).status === 200;
      } catch {
        up = false;
      }
    }
    expect(up, "the app-auth fixture didn't start").toBe(true);
    const work = mkdtempSync(join(tmpdir(), "vr-app-auth-"));
    dirs.push(work);
    const out = join(work, ".validationroom");
    const lines: string[] = [];
    const code = await runVerify(
      ["verify", "--app-dir", appDir, "--contract", join(appDir, "validationroom.yaml"), "--out", out, "--app-url", url],
      { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "", ...settings },
      (line) => lines.push(line),
    );
    const receipt = readFileSync(join(out, "receipt.json"), "utf-8");
    const parsed = JSON.parse(receipt) as { results: { rule: string; outcome: string; detail?: string; reason?: string }[] };
    return {
      code,
      text: lines.join("\n"),
      receipt,
      report: readFileSync(join(out, "report.md"), "utf-8"),
      result: (rule) => parsed.results.find((item) => item.rule === rule),
    };
  }

  it("holds when a note can only be reached by the user who made it", async () => {
    const made = await run({});
    expect(made.result("notes-are-the-owners")?.outcome, made.text).toBe("not_reproduced");
    expect(made.result("routes-need-sign-in")?.outcome, made.text).toBe("not_reproduced");
    expect(made.code, made.text).toBe(0);
    // No password, session or marker is in what the run keeps.
    for (const kept of [made.receipt, made.report, made.text]) {
      expect(kept).not.toContain("notes_session");
      expect(kept).not.toContain("vr-own-");
      expect(kept).not.toMatch(/Vr-[A-Za-z0-9_-]{20,}-9a/);
    }
  }, 60_000);

  it("fails when the app forgets to check the owner on a read", async () => {
    const made = await run({ FORGET_OWNER_ON: "read" });
    const result = made.result("notes-are-the-owners");
    expect(result?.outcome, made.text).toBe("proven_fail");
    expect(result?.detail).toContain("read it with GET /api/notes/{id}");
    expect(made.code).toBe(1);
  }, 60_000);

  it("fails when the app forgets to check the owner on a delete", async () => {
    const made = await run({ FORGET_OWNER_ON: "delete" });
    expect(made.result("notes-are-the-owners")?.detail, made.text).toContain("deleted it with DELETE /api/notes/{id}");
    expect(made.code).toBe(1);
  }, 60_000);

  it("holds and fails the same way when the session is a token", async () => {
    expect((await run({ SESSION_IN: "token" })).result("notes-are-the-owners")?.outcome).toBe("not_reproduced");
    child?.kill("SIGTERM");
    const made = await run({ SESSION_IN: "token", FORGET_OWNER_ON: "change" });
    expect(made.result("notes-are-the-owners")?.outcome, made.text).toBe("proven_fail");
  }, 60_000);

  it("tests with two accounts from the settings when made-up ones can't sign in", async () => {
    const made = await run(
      { CONFIRM_EMAIL: "1", SEED_USERS: "ann@example.test:pw-of-ann,ben@example.test:pw-of-ben" },
      {
        VR_USER_A_EMAIL: "ann@example.test",
        VR_USER_A_PASSWORD: "pw-of-ann",
        VR_USER_B_EMAIL: "ben@example.test",
        VR_USER_B_PASSWORD: "pw-of-ben",
      },
    );
    expect(made.result("notes-are-the-owners")?.outcome, made.text).toBe("not_reproduced");
    for (const kept of [made.receipt, made.report, made.text]) {
      expect(kept).not.toMatch(/pw-of-|ann@example|ben@example/);
    }
  }, 60_000);

  it("is not tested, and says why, when sign-in wants a confirmed email", async () => {
    const made = await run({ CONFIRM_EMAIL: "1" });
    const result = made.result("notes-are-the-owners");
    expect(result?.outcome, made.text).toBe("not_tested");
    expect(result?.reason).toContain("wants the email address confirmed");
    // The rule a visitor can be tested on still runs.
    expect(made.result("routes-need-sign-in")?.outcome).toBe("not_reproduced");
  }, 60_000);
});
