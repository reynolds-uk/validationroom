import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runInitCommand, runVerify } from "../packages/cli/src/main.js";
import { repoRoot } from "./harness.js";

// The rules every app gets, on a server that can be right or wrong about each:
// webhooks that check who sent them, and secret keys kept from the browser.
// init drafts the rules and verify tests them, with no AI key and no Supabase.
// Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "fixtures", "webhook-app");
// Shaped like a real key and made here, so no scanner finds one in the repository.
const MADE_UP_KEY = ["sk", "live", "validationroom0fixture0000"].join("_");

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port"))));
    });
  });

async function outcomes(flaw: Record<string, string>): Promise<{ failed: string[]; held: string[]; kept: string }> {
  const work = mkdtempSync(join(tmpdir(), "vr-webhook-app-"));
  const url = `http://127.0.0.1:${await freePort()}`;
  const child = spawn(process.execPath, [join(appDir, "server.js")], {
    env: { ...process.env, PORT: new URL(url).port, WEBHOOK_SECRET: "made-up", MADE_UP_KEY, ...flaw },
    stdio: "ignore",
  });
  const env = { HOME: work, NO_COLOR: "1", PATH: process.env["PATH"] ?? "" };
  const lines: string[] = [];
  const write = (line: string): void => void lines.push(line);
  const contract = join(work, "validationroom.yaml");
  const out = join(work, "out");
  const before = process.cwd();
  try {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if ((await fetch(url).catch(() => undefined))?.ok) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    process.chdir(work);
    expect(await runInitCommand(["init", "--app-dir", appDir, "--out", contract, "--no-ai"], env, write), lines.join("\n")).toBe(0);
    await runVerify(["verify", "--app-dir", appDir, "--contract", contract, "--out", out, "--app-url", url], env, write);
    const kept = readFileSync(join(out, "receipt.json"), "utf-8") + readFileSync(join(out, "report.md"), "utf-8") + lines.join("\n");
    const { results } = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as { results: { rule: string; outcome: string }[] };
    const having = (outcome: string) => results.filter((result) => result.outcome === outcome).map((result) => result.rule).sort();
    return { failed: having("proven_fail"), held: having("not_reproduced"), kept };
  } finally {
    process.chdir(before);
    child.kill("SIGTERM");
    rmSync(work, { recursive: true, force: true });
  }
}

const BOTH = ["no-secret-keys-in-browser", "webhooks-check-signatures"];

describe.skipIf(!enabled)("webhooks and secret keys, right and wrong", () => {
  it("holds when the app checks signatures and keeps its key", async () => {
    const { failed, held } = await outcomes({});
    expect(failed).toEqual([]);
    expect(held).toEqual(BOTH);
  }, 60_000);

  it("catches a webhook that takes an event from anyone", async () => {
    const { failed, held } = await outcomes({ ACCEPT_ANY_WEBHOOK: "1" });
    expect(failed).toEqual(["webhooks-check-signatures"]);
    expect(held).toContain("no-secret-keys-in-browser");
  }, 60_000);

  it("catches a secret key sent to the browser, and never writes the key down", async () => {
    const { failed, held, kept } = await outcomes({ LEAK_KEY: "1" });
    expect(failed).toEqual(["no-secret-keys-in-browser"]);
    expect(held).toContain("webhooks-check-signatures");
    expect(kept).not.toContain(MADE_UP_KEY);
  }, 60_000);
});
