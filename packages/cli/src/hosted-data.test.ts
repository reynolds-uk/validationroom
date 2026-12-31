import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runVerify } from "./main.js";

// The promise is that a run never reaches real data. The real CLI is run
// against a server that counts what it is sent, in a folder whose settings
// point at a hosted database. The count has to be nought, for every rule that
// goes through the app, and for a contract with only a routes: block, which is
// what init writes for most apps with no Supabase.

const CONTRACTS: Record<string, string> = {
  "only a routes: block": `
routes:
  private: ["POST /api/notes", "GET /api/notes/*"]
rules:
  - { id: keys, plain: No keys, type: client_secrets }`,
  ownership: `
auth: { sign_up: POST /api/sign-up, sign_in: POST /api/sign-in }
rules:
  - id: owners
    plain: A note is its owner's
    type: ownership
    create: POST /api/notes
    body: { text: "{marker}" }
    read: GET /api/notes/{id}
    change: PATCH /api/notes/{id}
    delete: DELETE /api/notes/{id}`,
  webhook_signature: `
rules:
  - { id: hook, plain: Refuses unsigned, type: webhook_signature, routes: ["POST /api/webhooks/pay"] }`,
  private_content: `
rules:
  - { id: page, plain: Nothing private, type: private_content, routes: ["GET /"], must_not_contain: ["private words"] }`,
  route_auth: `
rules:
  - { id: auth, plain: Needs sign-in, type: route_auth, routes: ["POST /api/notes"] }`,
  check: `
rules:
  - { id: own, plain: My check, type: check, as: anon, request: "POST /api/notes", fail_if: { status: 200 } }`,
};

let server: Server;
let requests: string[];
let url: string;
const dirs: string[] = [];

beforeEach(async () => {
  requests = [];
  server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.setHeader("set-cookie", "session=x");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ id: "1", ok: true }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function verify(
  contract: string,
  settings: string,
  extra: { args?: string[]; env?: Record<string, string> } = {},
): Promise<{ text: string; receipt: { results: { rule: string; outcome: string; reason?: string }[] } }> {
  const dir = mkdtempSync(join(tmpdir(), "vr-hosted-"));
  dirs.push(dir);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "notes", dependencies: { express: "5" } }));
  writeFileSync(join(dir, ".env"), settings);
  writeFileSync(join(dir, "validationroom.yaml"), `version: "0.1"\napp: { name: notes }${contract}\n`);
  const out = join(dir, ".validationroom");
  mkdirSync(out);
  const lines: string[] = [];
  await runVerify(
    ["verify", "--app-dir", dir, "--contract", join(dir, "validationroom.yaml"), "--out", out, "--app-url", url, ...(extra.args ?? [])],
    { HOME: dir, NO_COLOR: "1", VR_CONFIG_DIR: dir, ...(extra.env ?? {}) },
    (line) => lines.push(line),
  );
  return { text: lines.join("\n"), receipt: JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) };
}

const HOSTED = `MONGODB_URI=mongodb+srv://${"app:pw"}@cluster0.abcde.mongodb.net/notes\n`;

describe("an app whose settings point at a hosted database", () => {
  for (const [name, contract] of Object.entries(CONTRACTS)) {
    it(`is sent nothing: ${name}`, async () => {
      const { text, receipt } = await verify(contract, HOSTED);
      expect(requests).toEqual([]);
      expect(text).toContain("cluster0.abcde.mongodb.net");
      const throughApp = receipt.results.filter((result) => result.rule !== "keys");
      expect(throughApp.length).toBeGreaterThan(0);
      for (const result of throughApp) {
        // Never held: nothing was sent, so nothing was shown.
        expect(result.outcome).toBe("not_tested");
        expect(result.reason).toContain("nothing reaches real data");
      }
    });

    it(`is tested when the database is on this machine: ${name}`, async () => {
      await verify(contract, "MONGODB_URI=mongodb://127.0.0.1:27017/notes\n");
      expect(requests.length).toBeGreaterThan(0);
    });
  }

  it("counts a hosted address in the shell's own environment", async () => {
    await verify(CONTRACTS["route_auth"] ?? "", "", {
      env: { DATABASE_URL: "postgres://app:pw@db.example.com/notes" },
    });
    expect(requests).toEqual([]);
  });

  it("goes ahead when the person says the app they started uses local data", async () => {
    await verify(CONTRACTS["route_auth"] ?? "", HOSTED, { args: ["--app-uses-local-data"] });
    expect(requests).not.toEqual([]);
  });
});
