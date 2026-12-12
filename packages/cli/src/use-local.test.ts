import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { remoteDataSettings } from "./app-env.js";
import { writeLocalSettings } from "./use-local.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function app(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-use-local-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

// What `supabase status -o env` prints, with made-up local values.
const STATUS = [
  'API_URL="http://127.0.0.1:54321"',
  'DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"',
  'ANON_KEY="local-anon"',
  'SERVICE_ROLE_KEY="local-service"',
].join("\n");
const running = () => STATUS;
const ignored = () => true;

describe("use-local", () => {
  it("writes local values for the settings the app already uses, so verify sees local data", () => {
    const dir = app({
      ".env.local": [
        "SUPABASE_URL=https://abcdefgh.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY=real-production-key",
        "STRIPE_SECRET_KEY=sk_live_x",
      ].join("\n"),
    });
    const result = writeLocalSettings(dir, running, ignored);
    expect(result.written).toEqual(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
    const text = readFileSync(join(dir, ".env.development.local"), "utf-8");
    expect(text).toContain("SUPABASE_URL=http://127.0.0.1:54321");
    expect(text).toContain("SUPABASE_SERVICE_ROLE_KEY=local-service");
    // Never copies anything from the app's own files, and never touches them.
    expect(text).not.toContain("real-production-key");
    expect(text).not.toContain("STRIPE");
    expect(readFileSync(join(dir, ".env.local"), "utf-8")).toContain("real-production-key");
    expect(statSync(join(dir, ".env.development.local")).mode & 0o077).toBe(0);
    expect(remoteDataSettings(dir)).toEqual([]);
  });

  it("keeps the other lines of an existing .env.development.local and replaces only its own", () => {
    const dir = app({
      ".env.local": "NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=prod\n",
      ".env.development.local": "FEATURE_FLAG=on\nNEXT_PUBLIC_SUPABASE_URL=https://old.supabase.co\n",
    });
    writeLocalSettings(dir, running, ignored);
    const text = readFileSync(join(dir, ".env.development.local"), "utf-8");
    expect(text).toContain("FEATURE_FLAG=on");
    expect(text).not.toContain("old.supabase.co");
    expect(text).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon");
  });

  it("says what to do when local Supabase isn't running", () => {
    const dir = app({});
    expect(() => writeLocalSettings(dir, () => undefined, ignored)).toThrow(/validationroom start/);
  });
});
