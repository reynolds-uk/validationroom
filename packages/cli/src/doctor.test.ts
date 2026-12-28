import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  dockerFix,
  nextStep,
  renderChecks,
  runChecks,
  supabaseCliFix,
  wrap,
  type Check,
} from "./doctor.js";
import type { CommandRunner } from "./local-env.js";
import { makeStyle } from "./style.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function nextApp(withContract: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
  dirs.push(dir);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "expenses",
      dependencies: { next: "15.5.0", "@supabase/supabase-js": "2.0.0" },
    }),
  );
  mkdirSync(join(dir, "app"));
  if (withContract) {
    writeFileSync(join(dir, "validationroom.yaml"), "version: '0.1'\n");
    writeFileSync(join(dir, "validationroom.map.json"), "{}\n");
  }
  return dir;
}

const allUp: CommandRunner = (command, args) => {
  if (command === "docker") return "27.0.0";
  if (args[0] === "--version") return "2.60.0";
  return 'API_URL="http://127.0.0.1:54321"\nANON_KEY="a"\n';
};
const nothingUp: CommandRunner = () => undefined;
const up = (async () => new Response("ok", { status: 200 })) as typeof fetch;
const down = (async () => {
  throw new Error("refused");
}) as typeof fetch;

function byName(checks: Check[], name: string): Check | undefined {
  return checks.find((check) => check.name === name);
}

describe("runChecks", () => {
  it("passes when everything is in place", async () => {
    const checks = await runChecks({
      cwd: nextApp(true),
      env: { ANTHROPIC_API_KEY: "k", GOOGLE_GENERATIVE_AI_API_KEY: "g" },
      run: allUp,
      fetchImpl: up,
      nodeVersion: "22.11.0",
    });
    expect(checks.every((check) => check.level === "ok")).toBe(true);
    expect(byName(checks, "AI key")?.detail).toBe(
      "2 AI vendors, Anthropic and Google. Each checks the other's rules.",
    );
    expect(nextStep(checks)).toMatch(/validationroom verify/);
  });

  it("says how to fix each missing piece", async () => {
    const checks = await runChecks({
      cwd: nextApp(false),
      env: {},
      run: nothingUp,
      fetchImpl: down,
      nodeVersion: "20.10.0",
    });
    expect(byName(checks, "Node.js")?.level).toBe("fail");
    expect(byName(checks, "Docker")?.detail).toBe("not installed");
    expect(byName(checks, "Supabase")?.fix).toMatch(/brew install/);
    expect(byName(checks, "AI key")?.level).toBe("warn");
    expect(byName(checks, "Contract")?.fix).toMatch(/validationroom init/);
    expect(nextStep(checks)).toMatch(/Node 22/);
  });

  it("asks for supabase start when the CLI is there but nothing is running", async () => {
    const run: CommandRunner = (command, args) =>
      command === "supabase" && args[0] === "--version" ? "2.60.0" : undefined;
    const checks = await runChecks({
      cwd: nextApp(true),
      env: {},
      run,
      fetchImpl: down,
      nodeVersion: "22.0.0",
    });
    expect(byName(checks, "Supabase")?.fix).toMatch(/validationroom start/);
  });

  it("counts a local Supabase named in SUPABASE_URL that answers, and nothing remote", async () => {
    const local = await runChecks({
      cwd: nextApp(true),
      env: { SUPABASE_URL: "http://127.0.0.1:54321" },
      run: nothingUp,
      fetchImpl: up,
      nodeVersion: "22.0.0",
    });
    expect(byName(local, "Supabase")?.detail).toBe(
      "running at http://127.0.0.1:54321 (from SUPABASE_URL)",
    );
    const remote = await runChecks({
      cwd: nextApp(true),
      env: { SUPABASE_URL: "https://abcdefgh.supabase.co" },
      run: nothingUp,
      fetchImpl: up,
      nodeVersion: "22.0.0",
    });
    expect(byName(remote, "Supabase")?.level).toBe("fail");
  });

  it("outside an app folder, checks only what applies and says where to go", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(join(dir, ".env.local"), "SUPABASE_URL=https://abcdefgh.supabase.co\n");
    const checks = await runChecks({ cwd: dir, env: {}, run: allUp, fetchImpl: up, nodeVersion: "22.0.0" });
    expect(checks.map((check) => check.name)).toEqual(["Node.js", "App", "AI key"]);
    expect(byName(checks, "App")?.detail).toBe(`${dir} isn't an app folder (no package.json or supabase/ folder)`);
    expect(nextStep(checks)).toMatch(/^Go to your app's folder/);
  });

  it("points to init once the setup works but there is no contract", async () => {
    const checks = await runChecks({
      cwd: nextApp(false),
      env: { ANTHROPIC_API_KEY: "k" },
      run: allUp,
      fetchImpl: up,
      nodeVersion: "22.0.0",
    });
    expect(nextStep(checks)).toBe("See who can reach what in this app: npx validationroom map");
  });

  it("doesn't count a key its provider refuses, and says which", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dashboard", dependencies: {} }));
    const anthropicRefuses = (async (url: string) =>
      new Response("{}", {
        status: new URL(String(url)).hostname === "api.anthropic.com" ? 401 : 200,
      })) as typeof fetch;
    const env = { ANTHROPIC_API_KEY: "k".repeat(30), OPENROUTER_API_KEY: "r".repeat(30) };
    const asked = await runChecks({ cwd: dir, env, run: nothingUp, fetchImpl: anthropicRefuses, nodeVersion: "22.0.0", checkKeys: true });
    const key = byName(asked, "AI key");
    expect(key?.level).toBe("warn");
    expect(key?.detail).toContain("Anthropic refused its key.");
    expect(key?.detail).toContain("One AI model, from OpenRouter");
    expect(key?.fix).toContain("/disconnect");
    // Without the check, both are taken at their word, as before.
    const unasked = await runChecks({ cwd: dir, env, run: nothingUp, fetchImpl: anthropicRefuses, nodeVersion: "22.0.0" });
    expect(byName(unasked, "AI key")?.detail).toContain("2 AI vendors");
  });

  it("shows only Node, App, AI key, App server, Access map and Contract for an app with no Supabase", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dashboard", dependencies: {} }));
    const checks = await runChecks({
      cwd: dir,
      env: {},
      run: nothingUp,
      fetchImpl: down,
      nodeVersion: "22.0.0",
    });
    expect(checks.map((check) => check.name)).toEqual([
      "Node.js",
      "App",
      "AI key",
      "App server",
      "Access map",
      "Contract",
    ]);
    const app = byName(checks, "App");
    expect(app?.level).toBe("ok");
    expect(app?.detail).toBe(
      "dashboard: no Supabase, so the database tests are skipped and the app's own routes are tested.",
    );
    expect(nextStep(checks)).toBe("See who can reach what in this app: npx validationroom map");
  });

  it("warns when the app's .env files point at a hosted database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "shop", dependencies: { next: "15", "@supabase/supabase-js": "2.0.0" } }),
    );
    writeFileSync(join(dir, ".env.local"), "NEXT_PUBLIC_SUPABASE_URL=https://abcdefgh.supabase.co\n");
    const checks = await runChecks({ cwd: dir, env: {}, run: allUp, fetchImpl: up });
    const data = byName(checks, "App data");
    expect(data?.level).toBe("warn");
    expect(data?.detail).toBe("NEXT_PUBLIC_SUPABASE_URL in .env.local points at abcdefgh.supabase.co");
    expect(data?.fix).toContain("validationroom use-local");
  });

  it("warns, without stopping, on a Supabase app that isn't Next.js", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "vite-app", dependencies: { "@supabase/supabase-js": "2.0.0" } }),
    );
    const checks = await runChecks({ cwd: dir, env: {}, run: allUp, fetchImpl: up });
    expect(byName(checks, "App")?.level).toBe("warn");
    expect(byName(checks, "App")?.detail).toBe("vite-app: Supabase, but not a Next.js App Router app");
  });

  it("passes a TanStack Start app with a routes folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "start-app",
        dependencies: { "@supabase/supabase-js": "2.0.0", "@tanstack/react-start": "1.0.0" },
      }),
    );
    mkdirSync(join(dir, "src", "routes"), { recursive: true });
    const checks = await runChecks({ cwd: dir, env: {}, run: allUp, fetchImpl: up });
    expect(byName(checks, "App")?.level).toBe("ok");
    expect(byName(checks, "App")?.detail).toBe(
      `start-app: TanStack Start with Supabase (${join("src", "routes")}/)`,
    );
  });
});

describe("renderChecks", () => {
  it("prints one line per check, plus the fix when something is wrong", () => {
    const lines = renderChecks(
      [
        { name: "Docker", level: "ok", detail: "running" },
        { name: "Supabase", level: "fail", detail: "not running", fix: "Run: supabase start" },
      ],
      makeStyle(false),
    );
    expect(lines).toEqual([
      "  ✓ Docker    running",
      "  ✗ Supabase  not running",
      "              Run: supabase start",
    ]);
  });

  it("wraps a long fix to fit an 80-column window", () => {
    const fix = "Start your app (npm run dev) before verify. Set APP_URL if it uses another port.";
    const lines = renderChecks([{ name: "App server", level: "warn", detail: "down", fix }], makeStyle(false));
    expect(lines.length).toBe(3);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(80);
    expect(wrap("one two three", 7)).toEqual(["one two", "three"]);
    const reworded = renderChecks(
      [{ name: "AI key", level: "warn", detail: "none", fix: "Run: npx validationroom init" }],
      makeStyle(false),
      (text) => text.replace("Run: npx validationroom init", "Type /init"),
    );
    expect(reworded[1]?.trim()).toBe("Type /init");
  });
});

describe("install advice for the machine", () => {
  it("tells a stopped Docker from a missing one", async () => {
    const stopped: typeof nothingUp = (command, args) =>
      command === "docker" && args[0] === "--version" ? "Docker version 27" : undefined;
    // Docker is only looked for in an app that has a database to start.
    const dir = mkdtempSync(join(tmpdir(), "vr-doctor-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ dependencies: { next: "15.5.29", "@supabase/supabase-js": "2.0.0" } }),
    );
    const checks = await runChecks({
      cwd: dir,
      env: {},
      run: stopped,
      fetchImpl: up,
      nodeVersion: "22.0.0",
      platform: "darwin",
    });
    const docker = checks.find((check) => check.name === "Docker");
    expect(docker?.detail).toBe("installed, but not running");
    expect(docker?.fix).toContain("Open Docker Desktop");
    expect(dockerFix(false, "darwin")).toContain("brew install orbstack");
    expect(dockerFix(false, "win32")).toContain("windows-install");
    expect(dockerFix(true, "linux")).toContain("systemctl start docker");
  });

  it("names the Supabase CLI install for each platform", () => {
    expect(supabaseCliFix("darwin")).toBe("Install it: brew install supabase/tap/supabase");
    expect(supabaseCliFix("win32")).toContain("scoop install supabase");
    expect(supabaseCliFix("linux")).toContain("supabase.com/docs");
  });
});
