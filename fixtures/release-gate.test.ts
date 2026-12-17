import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runExport, runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// examples/release-gate is what docs/vercel.md tells people to copy. This runs
// the real CLI on it both ways: as written the run passes (exit 0), and with
// the flaw planted it fails (exit 1), which is what makes the GitHub check
// red. The in-toto statement made from each receipt says the same.
// Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "examples", "release-gate");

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

describe.skipIf(!enabled)("the release-gate example", () => {
  let child: ChildProcess | undefined;
  const dirs: string[] = [];

  afterEach(() => {
    child?.kill("SIGTERM");
    child = undefined;
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  async function run(open: boolean): Promise<{ code: number; text: string; out: string }> {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(appDir, "server.js")], {
      env: { ...process.env, PORT: String(port), ...(open ? { LEAVE_NOTES_OPEN: "1" } : {}) },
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
    expect(up, "the example app didn't start").toBe(true);
    const work = mkdtempSync(join(tmpdir(), "vr-release-gate-"));
    dirs.push(work);
    const out = join(work, ".validationroom");
    const lines: string[] = [];
    const code = await runVerify(
      ["verify", "--app-dir", appDir, "--contract", join(appDir, "validationroom.yaml"), "--out", out, "--app-url", url],
      { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" },
      (line) => lines.push(line),
    );
    return { code, text: lines.join("\n"), out };
  }

  function statement(out: string): { predicate: { result: string; failedTests: string[]; passedTests: string[] } } | undefined {
    const receipt = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as { subject: { commit: string } };
    // A checkout with no commit has nothing for the statement to be about.
    if (!/^[0-9a-f]{40}$/.test(receipt.subject.commit)) {
      return undefined;
    }
    expect(runExport(["export", join(out, "receipt.json")], () => undefined)).toBe(0);
    return JSON.parse(readFileSync(join(out, "receipt.intoto.json"), "utf-8"));
  }

  it("passes as written", async () => {
    const { code, text, out } = await run(false);
    expect(code, text).toBe(0);
    expect(text).toContain("No problems reproduced");
    const made = statement(out);
    if (made !== undefined) {
      expect(made.predicate.result).toBe("PASSED");
      expect(made.predicate.passedTests).toEqual(["routes-need-sign-in"]);
    }
  }, 60_000);

  it("fails with the flaw planted, and names the request that got through", async () => {
    const { code, text, out } = await run(true);
    expect(code, text).toBe(1);
    expect(text).toContain("GET /api/notes answered anon with HTTP 200.");
    const made = statement(out);
    if (made !== undefined) {
      expect(made.predicate.result).toBe("FAILED");
      expect(made.predicate.failedTests).toEqual(["routes-need-sign-in"]);
    }
  }, 60_000);
});
