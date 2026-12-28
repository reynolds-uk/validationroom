import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import yaml from "js-yaml";
import { runInitCommand, runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// The whole path on an app that signs people in with Better Auth, the real
// library: init reads the code, drafts how to sign in and an ownership rule,
// and asks; verify signs two users up through Better Auth and tests one
// against the other. Nothing in the contract is written for the test.
// Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const source = join(repoRoot, "fixtures", "better-auth");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

describe.skipIf(!enabled)("an app that uses Better Auth", () => {
  let child: ChildProcess | undefined;
  const dirs: string[] = [];
  afterEach(() => {
    child?.kill("SIGTERM");
    child = undefined;
    dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });

  async function start(env: Record<string, string>): Promise<string> {
    child?.kill("SIGTERM");
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    let said = "";
    child = spawn(process.execPath, [join(source, "server.js")], { env: { ...process.env, PORT: String(port), ...env } });
    child.stderr?.on("data", (chunk: Buffer) => (said += chunk.toString("utf-8")));
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const up = await fetch(`${url}/api/health`).then((response) => response.ok, () => false);
      if (up) {
        return url;
      }
    }
    throw new Error(`the better-auth fixture didn't start: ${said}`);
  }

  it("drafts the rule from the code, holds on the right app, and catches each forgotten check", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-better-"));
    dirs.push(dir);
    cpSync(source, dir, { recursive: true });
    const env = { HOME: dir, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" };
    const contract = join(dir, "validationroom.yaml");
    const asked: string[] = [];
    const lines: string[] = [];
    await runInitCommand(
      ["init", "--no-ai", "--app-dir", dir, "--out", contract],
      env,
      (line) => lines.push(line),
      async (question) => {
        asked.push(question.question);
        return "yes";
      },
    );
    const drafted = yaml.load(readFileSync(contract, "utf-8")) as { auth?: unknown; rules: { type: string }[] };
    expect(asked, lines.join("\n")).toHaveLength(1);
    expect(asked[0]).toContain("Only the user who made a record with POST /api/tasks can read, change or delete it.");
    expect(drafted.auth).toEqual({
      sign_up: "POST /api/auth/sign-up/email",
      sign_in: "POST /api/auth/sign-in/email",
      extra: { name: "ValidationRoom Test" },
    });

    for (const [flaw, outcome, words] of [
      ["", "not_reproduced", "tried to read, change and delete it and couldn't"],
      ["read", "proven_fail", "read it with GET /api/tasks/{id}"],
      ["change", "proven_fail", "changed it with PATCH /api/tasks/{id}"],
      ["delete", "proven_fail", "deleted it with DELETE /api/tasks/{id}"],
    ] as const) {
      const url = await start({ FORGET_OWNER_ON: flaw });
      const said: string[] = [];
      const out = join(dir, `.validationroom-${flaw}`);
      await runVerify(["verify", "--app-dir", dir, "--contract", contract, "--out", out, "--app-url", url], env, (line) => said.push(line));
      const receipt = readFileSync(join(out, "receipt.json"), "utf-8");
      const result = (JSON.parse(receipt) as { results: { rule: string; outcome: string; detail?: string }[] }).results.find(
        (item) => item.rule === "tasks-belong-to-their-maker",
      );
      expect(result?.outcome, said.join("\n")).toBe(outcome);
      expect(result?.detail).toContain(words);
      expect(receipt).not.toContain("better-auth.session_token");
    }
  }, 120_000);
});
