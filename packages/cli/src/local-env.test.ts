import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseEnvText, readSupabaseStatus, withLocalDefaults, type CommandRunner } from "./local-env.js";

const STATUS = [
  'API_URL="http://127.0.0.1:54321"',
  'ANON_KEY="local-anon"',
  'SERVICE_ROLE_KEY="local-service"',
  'DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"',
  "",
].join("\n");

function runner(output: string | undefined): CommandRunner & { calls: number } {
  const run = (() => {
    run.calls += 1;
    return output;
  }) as CommandRunner & { calls: number };
  run.calls = 0;
  return run;
}

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-env-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("parseEnvText", () => {
  it("reads KEY=value lines and strips quotes and comments", () => {
    expect(
      parseEnvText('# comment\nA=1\nexport B="two"\nC=\'three\'\n\nnot a line\n'),
    ).toEqual({ A: "1", B: "two", C: "three" });
  });
});

describe("readSupabaseStatus", () => {
  it("reads the local URLs and keys", () => {
    expect(readSupabaseStatus("/app", runner(STATUS))).toEqual({
      apiUrl: "http://127.0.0.1:54321",
      anonKey: "local-anon",
      serviceKey: "local-service",
      dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    });
  });

  it("falls back to the newer publishable and secret keys", () => {
    const status = 'API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_x"\nSECRET_KEY="sb_secret_y"\n';
    expect(readSupabaseStatus("/app", runner(status))).toEqual({
      apiUrl: "http://127.0.0.1:54321",
      anonKey: "sb_publishable_x",
      serviceKey: "sb_secret_y",
    });
  });

  it("returns undefined when Supabase isn't running", () => {
    expect(readSupabaseStatus("/app", runner(undefined))).toBeUndefined();
  });
});

describe("withLocalDefaults", () => {
  it("fills the Supabase settings from supabase status", () => {
    const { env } = withLocalDefaults({}, tempDir(), runner(STATUS));
    expect(env["SUPABASE_URL"]).toBe("http://127.0.0.1:54321");
    expect(env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]).toBe("local-anon");
    expect(env["SUPABASE_SERVICE_ROLE_KEY"]).toBe("local-service");
    expect(env["DATABASE_URL"]).toContain("127.0.0.1:54322");
  });

  it("never overrides what is already set", () => {
    const run = runner(STATUS);
    const set = {
      SUPABASE_URL: "http://localhost:9999",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "mine",
      SUPABASE_SERVICE_ROLE_KEY: "mine",
      DATABASE_URL: "postgresql://localhost/mine",
    };
    const { env } = withLocalDefaults(set, tempDir(), run);
    expect(env).toEqual(set);
    expect(run.calls).toBe(0);
  });

  it("prefers local Supabase over a hosted URL in .env, but takes AI keys from it", () => {
    const dir = tempDir();
    writeFileSync(
      join(dir, ".env.local"),
      "NEXT_PUBLIC_SUPABASE_URL=https://abc.supabase.co\nANTHROPIC_API_KEY=sk-test\n",
    );
    const { env, fromDotEnv } = withLocalDefaults({}, dir, runner(STATUS));
    expect(env["SUPABASE_URL"]).toBe("http://127.0.0.1:54321");
    expect(env["NEXT_PUBLIC_SUPABASE_URL"]).toBeUndefined();
    expect(env["ANTHROPIC_API_KEY"]).toBe("sk-test");
    expect(fromDotEnv).toEqual(["ANTHROPIC_API_KEY"]);
  });

  it("uses .env Supabase settings when local Supabase isn't running", () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), "SUPABASE_URL=http://127.0.0.1:54321\n");
    const { env } = withLocalDefaults({}, dir, runner(undefined));
    expect(env["SUPABASE_URL"]).toBe("http://127.0.0.1:54321");
  });
});
