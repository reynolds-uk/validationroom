import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import yaml from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runInitCommand, runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// The real CLI on a plain Node server with no framework and no Supabase:
// fixtures/node-app. init has to find its routes by reading the code, and
// verify has to give each route the result the app earns: the open API route
// fails, the guarded one holds, a route listed as public is not tested, and a
// page that prints a private note to anyone fails the private_content rule
// while a page that sends visitors to sign in holds. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "fixtures", "node-app");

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
  name: node-notes
routes:
  public: ["GET /", "GET /login"]
  private: ["GET /api/notes", "GET /api/secret"]
rules:
  - id: open-api-route
    type: route_auth
    routes: ["GET /api/notes"]
  - id: guarded-api-route
    type: route_auth
    routes: ["GET /api/secret"]
  - id: home-page
    type: route_auth
    routes: ["GET /"]
  - id: dashboard-shows-nothing-private
    type: private_content
    routes: ["GET /dashboard"]
    must_not_contain: ["fixture-private-note-7731"]
  - id: account-shows-nothing-private
    type: private_content
    routes: ["GET /account"]
    must_not_contain: ["fixture-private-note-7731"]
`;

describe.skipIf(!enabled)("a plain Node server with no Supabase", () => {
  let child: ChildProcess;
  let url: string;
  let work: string;
  let output = "";

  beforeAll(async () => {
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    work = mkdtempSync(join(tmpdir(), "vr-node-app-"));
    child = spawn(process.execPath, [join(appDir, "server.js")], {
      env: { ...process.env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    let up = false;
    for (let attempt = 0; attempt < 30 && !up; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        up = (await fetch(`${url}/login`)).status === 200;
      } catch {
        up = false;
      }
    }
    if (!up) {
      throw new Error(`The node-app fixture didn't start.\n${output}`);
    }
  }, 30_000);

  afterAll(() => {
    child?.kill("SIGTERM");
    if (work !== undefined) {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it("finds the routes by reading the code, and drafts the routes block", async () => {
    const lines: string[] = [];
    const contractPath = join(work, "drafted.yaml");
    const before = process.cwd();
    process.chdir(work);
    try {
      const code = await runInitCommand(
        ["init", "--app-dir", appDir, "--out", contractPath, "--no-ai"],
        { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" },
        (line) => lines.push(line),
      );
      expect(code, lines.join("\n")).toBe(0);
    } finally {
      process.chdir(before);
    }
    const text = lines.join("\n");
    expect(text).toContain("by reading the code. There may be more.");
    const drafted = yaml.load(readFileSync(contractPath, "utf-8")) as {
      routes: { public: string[]; private: string[] };
      rules: { id: string; type: string; routes?: string[] }[];
    };
    expect(drafted.routes.private).toEqual(
      expect.arrayContaining(["GET /api/notes", "GET /api/secret", "POST /api/notes"]),
    );
    expect(drafted.routes.public).toEqual(expect.arrayContaining(["GET /", "GET /login"]));
    expect(drafted.rules.find((rule) => rule.id === "routes-need-sign-in")?.type).toBe("route_auth");
  });

  it("gives each route the result it earns", async () => {
    writeFileSync(join(work, "validationroom.yaml"), CONTRACT);
    const lines: string[] = [];
    const out = join(work, ".validationroom");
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
      { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" },
      (line) => lines.push(line),
    );
    const text = lines.join("\n");
    const receipt = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as {
      mode?: string;
      results: { rule: string; outcome: string }[];
    };
    const outcome = (rule: string) => receipt.results.find((item) => item.rule === rule)?.outcome;

    expect(receipt.mode, text).toBe("app-only");
    expect(outcome("open-api-route"), text).toBe("proven_fail");
    expect(outcome("guarded-api-route"), text).toBe("not_reproduced");
    expect(outcome("home-page"), text).toBe("not_applicable");
    expect(outcome("dashboard-shows-nothing-private"), text).toBe("proven_fail");
    expect(outcome("account-shows-nothing-private"), text).toBe("not_reproduced");
    expect(code).toBe(1);
    // The private note is never copied into what the run keeps.
    expect(readFileSync(join(out, "receipt.json"), "utf-8")).not.toContain("fixture-private-note-7731");
    expect(readFileSync(join(out, "report.md"), "utf-8")).not.toContain("fixture-private-note-7731");
  });
});
