import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyFixture,
  connectDatabase,
  contractSourceFor,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  resetDatabase,
  waitForAuth,
  type LocalSupabase,
} from "./harness.js";

// The built CLI in a real pseudo-terminal, typed at the way a person would,
// on the isolation-broken fixture. It checks what the screen shows and prints
// the raw transcript (base64, between markers) so it can be looked at.
// Runs with VR_TRANSCRIPT=1 after `pnpm build` and `supabase start`.

const enabled = process.env["VR_TRANSCRIPT"] === "1";
const cli = resolve("packages/cli/dist/cli.js");
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");

interface Session {
  columns: number;
  env: Record<string, string>;
  cwd: string;
  commands: Step[];
}

/** A command, or a command followed by keys pressed one at a time once it is running. */
type Step = string | { type: string; keys: string[] };

const DOWN = `${String.fromCharCode(27)}[B`;
const ESC = String.fromCharCode(27);

/** Runs the CLI under `script`, sending each command once the prompt is back. */
function runSession(session: Session): Promise<string> {
  const file = join(mkdtempSync(join(tmpdir(), "vr-tty-")), "transcript.txt");
  const inner = `stty cols ${session.columns} rows 50; exec node ${cli}`;
  const child = spawn("script", ["-q", "-f", "-e", "-c", inner, file], {
    cwd: session.cwd,
    env: session.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let screen = "";
  let prompts = 0;
  const queue = [...session.commands];
  child.stdout.on("data", (chunk: Buffer) => {
    screen += chunk.toString("utf-8");
    const seen = screen.replace(ANSI, "").split("vr › ").length - 1;
    if (seen > prompts) {
      prompts = seen;
      const next = queue.shift();
      if (typeof next === "string") {
        setTimeout(() => child.stdin.write(`${next}\r`), 300);
      } else if (next !== undefined) {
        // Keys go in slowly: a lone Esc is only told from an arrow key by the pause after it.
        setTimeout(() => child.stdin.write(`${next.type}\r`), 300);
        next.keys.forEach((key, index) => {
          setTimeout(() => child.stdin.write(key), 1300 + index * 900);
        });
      }
    }
  });
  return new Promise((done, fail) => {
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`The session didn't finish. Screen so far:\n${screen.replace(ANSI, "")}`));
    }, 150_000);
    child.on("exit", () => {
      clearTimeout(timer);
      const transcript = readFileSync(file, "utf-8");
      rmSync(file, { force: true });
      done(transcript);
    });
  });
}

function show(name: string, transcript: string): void {
  console.log(
    `VR-TRANSCRIPT-BEGIN ${name}\n${Buffer.from(transcript).toString("base64")}\nVR-TRANSCRIPT-END ${name}`,
  );
}

describe.skipIf(!enabled)("the terminal, as a person sees it", () => {
  let supabase: LocalSupabase;
  let client: Client;
  let appDir: string;
  let home: string;
  let env: Record<string, string>;

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    await resetDatabase(client);
    await applyFixture(client, supabase, "isolation-broken", "flawed");
    await waitForAuth(supabase);
    appDir = prepareAppDir("isolation-broken", "flawed");
    writeFileSync(join(appDir, "validationroom.yaml"), contractSourceFor("isolation-broken", "flawed"));
    home = mkdtempSync(join(tmpdir(), "vr-home-"));
    // No CI variable: the CLI treats this as a person at a terminal.
    env = {
      HOME: home,
      PATH: process.env["PATH"] ?? "",
      LANG: "C.UTF-8",
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      SUPABASE_URL: supabase.apiUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
      DATABASE_URL: supabase.dbUrl,
    };
  }, 120_000);

  afterAll(async () => {
    await resetDatabase(client);
    await client.end();
    removeAppDir(appDir);
    rmSync(home, { recursive: true, force: true });
  });

  it("opens with the banner and runs a whole session", async () => {
    const transcript = await runSession({
      columns: 100,
      env,
      cwd: appDir,
      commands: ["/help", "/doctor", "/verify", "/report", "/passport", "ls", "/exit"],
    });
    show("full-100", transcript);
    const screen = transcript.replace(ANSI, "");
    expect(screen).toContain("█▀▀▄ ▄▀▀▄ ▄▀▀▄ █▄ ▄█");
    expect(screen).toContain("developer preview");
    expect(transcript).toContain("\u001b[38;2;");
    expect(screen).toContain("Results: 2 failed");
    // Inside the session, advice names /commands, not shell commands.
    expect(screen).not.toContain("npx validationroom");
    expect(screen).not.toContain("validationroom passport");
    expect(screen).not.toContain("  Commands");
    expect(screen).toContain("That isn't a ValidationRoom command.");
    expect(screen).toContain("Bye.");
  }, 180_000);

  it("picks from a list with the arrow keys, and Esc leaves without changing anything", async () => {
    const transcript = await runSession({
      columns: 100,
      env,
      cwd: appDir,
      commands: [
        // Down to OpenAI, then Esc at the list.
        { type: "/connect", keys: [DOWN, ESC] },
        // Enter takes the first provider, then Esc at the key.
        { type: "/connect", keys: ["\r", ESC] },
        // Something that is plainly not a key.
        { type: "/connect", keys: [DOWN, DOWN, DOWN, "\r", "4\r"] },
        "/disconnect",
        "/exit",
      ],
    });
    show("menu-100", transcript);
    const screen = transcript.replace(ANSI, "");
    expect(screen).toContain("↑ ↓ to move");
    expect(screen).toContain("  › Anthropic");
    expect(screen).toContain("  › OpenAI");
    expect(screen).toContain("Paste the Anthropic key");
    expect(screen).toContain("Paste the OpenRouter key");
    expect(screen.split("Nothing changed.").length - 1).toBe(2);
    expect(screen).toContain("That doesn't look like a key, so nothing changed.");
    expect(screen).toContain("No key is saved");
    // Keys pressed in a list never end up typed at the prompt.
    expect(screen).not.toContain("Unknown command");
    expect(screen).not.toContain("That isn't a ValidationRoom command.");
    expect(screen).toContain("Bye.");
    expect(readdirSync(home).some((name) => name.includes("credentials"))).toBe(false);
  }, 120_000);

  it("fits a narrow window and a 256-colour terminal", async () => {
    const narrowEnv = { ...env };
    delete narrowEnv["COLORTERM"];
    const transcript = await runSession({
      columns: 64,
      env: narrowEnv,
      cwd: appDir,
      commands: ["/exit"],
    });
    show("narrow-64", transcript);
    const lines = transcript.replace(ANSI, "").split(/\r?\n/);
    expect(lines.some((line) => line.includes("█▀▀▄ ▄▀▀▄ ▄▀▀▄ █▄ ▄█"))).toBe(true);
    expect(transcript).toContain("\u001b[38;5;");
    expect(transcript).not.toContain("\u001b[38;2;");
    // Line 0 is script's own header.
    const top = lines.slice(1, lines.findIndex((line) => line.includes("Setup")));
    expect(Math.max(...top.map((line) => line.length))).toBeLessThanOrEqual(64);
  }, 60_000);
});
