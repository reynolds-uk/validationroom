import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appBlockedReason, contractCallsApp, remoteDataSettings } from "./app-env.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function app(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-app-env-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe("the app's data settings", () => {
  it("finds a hosted Supabase in .env.local, the usual way an app reaches production", () => {
    const dir = app({
      ".env.local":
        'NEXT_PUBLIC_SUPABASE_URL="https://abcdefgh.supabase.co"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=x\n',
    });
    expect(remoteDataSettings(dir)).toEqual([
      { variable: "NEXT_PUBLIC_SUPABASE_URL", file: ".env.local", host: "abcdefgh.supabase.co" },
    ]);
  });

  it("lets .env.development.local override .env.local, as the dev server does", () => {
    const dir = app({
      ".env.local": "SUPABASE_URL=https://abcdefgh.supabase.co\n",
      ".env.development.local": "SUPABASE_URL=http://127.0.0.1:54321\n",
    });
    expect(remoteDataSettings(dir)).toEqual([]);
  });

  it("finds a remote Postgres URL and ignores comments and other settings", () => {
    const dir = app({
      ".env": [
        "# DATABASE_URL=postgres://u:p@localhost:5432/db",
        "export DATABASE_URL=postgres://user:p%40ss@db.example.com:5432/app # prod",
        "STRIPE_KEY=sk_test_x",
      ].join("\n"),
    });
    expect(remoteDataSettings(dir)).toEqual([
      { variable: "DATABASE_URL", file: ".env", host: "db.example.com" },
    ]);
  });

  it("finds nothing when there are no settings files", () => {
    expect(remoteDataSettings(app({}))).toEqual([]);
  });

  it("says why the app tests didn't run and how to fix it, without the full URL", () => {
    const reason = appBlockedReason([
      { variable: "NEXT_PUBLIC_SUPABASE_URL", file: ".env.local", host: "abcdefgh.supabase.co" },
    ]);
    expect(reason).toContain("NEXT_PUBLIC_SUPABASE_URL in .env.local points at abcdefgh.supabase.co");
    expect(reason).toContain(".env.development.local");
    expect(reason).toContain("--app-uses-local-supabase");
  });
});

describe("which contracts call the app", () => {
  it("counts route rules and checks that call the app, not checks that go to Supabase", () => {
    expect(contractCallsApp([{ type: "isolation" }, { type: "private" }])).toBe(false);
    expect(contractCallsApp([{ type: "route_auth" }])).toBe(true);
    expect(contractCallsApp([{ type: "check", request: "GET /api/invoices/{vr_a.id}" }])).toBe(true);
    expect(contractCallsApp([{ type: "check", request: "PATCH supabase:/rest/v1/receipts" }])).toBe(
      false,
    );
  });
});
