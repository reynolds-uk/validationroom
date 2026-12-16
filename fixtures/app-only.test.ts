import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// The real CLI's verify on an app with no Supabase: the TanStack Start fixture
// app, running on its dev server. The contract has one check on a server
// function that answers anyone, and one rule that needs a database. The check
// has to run and fail; the other has to be not_applicable. No Supabase is
// running or named. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "fixtures", "tanstack", "app");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address !== null
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
  });
}

const CONTRACT = `version: "0.1"
app:
  name: tanstack-notes
rules:
  - id: open-notes-answer-anyone
    type: check
    as: anon
    request: GET serverfn:openNotes
    fail_if:
      status: 2xx
  - id: notes-owner-only
    type: isolation
    table: public.notes
    owner: user_id
    operations: [select]
`;

describe.skipIf(!enabled)("verify on an app with no Supabase", () => {
  let child: ChildProcess;
  let url: string;
  let output = "";
  let work: string;

  beforeAll(async () => {
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    work = mkdtempSync(join(tmpdir(), "vr-app-only-"));
    writeFileSync(join(work, "validationroom.yaml"), CONTRACT);
    child = spawn(
      join(appDir, "node_modules", ".bin", "vite"),
      ["dev", "--port", String(port), "--strictPort", "--host", "127.0.0.1"],
      { cwd: appDir, stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    let up = false;
    for (let attempt = 0; attempt < 90 && !up; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        up =
          (
            await fetch(`${url}/src/lib/notes.ts`, {
              headers: { Accept: "*/*", "Sec-Fetch-Dest": "script" },
            })
          ).status === 200;
      } catch {
        up = false;
      }
    }
    if (!up) {
      throw new Error(`The TanStack fixture app didn't start.\n${output.slice(-3000)}`);
    }
  }, 150_000);

  afterAll(() => {
    child?.kill("SIGTERM");
    if (work !== undefined) {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("runs the check on the app and marks the database rule not_applicable", async () => {
    const lines: string[] = [];
    const out = join(work, ".validationroom");
    // No Supabase settings, and a home folder with no saved keys, so no model is called.
    const env = { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" };
    const code = await runVerify(
      [
        "verify",
        "--app-dir",
        appDir,
        "--contract",
        join(work, "validationroom.yaml"),
        "--out",
        out,
        "--app-url",
        url,
      ],
      env,
      (line) => lines.push(line),
    );
    const text = lines.join("\n");
    const receipt = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as {
      mode?: string;
      results: { rule: string; outcome: string; reason?: string }[];
    };
    const result = (rule: string) => receipt.results.find((item) => item.rule === rule);

    expect(receipt.mode, text).toBe("app-only");
    expect(result("open-notes-answer-anyone")?.outcome, `${text}\n${output.slice(-2000)}`).toBe(
      "proven_fail",
    );
    expect(result("notes-owner-only")).toEqual({
      rule: "notes-owner-only",
      outcome: "not_applicable",
      reason: "This app has no Supabase project.",
    });
    // A proven failure fails the run.
    expect(code).toBe(1);
    expect(text).not.toMatch(/Docker|supabase start/i);
  });
});
