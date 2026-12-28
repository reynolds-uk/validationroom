import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appBlockedReason, contractCallsApp, remoteDataHost, remoteDataSettings } from "./app-env.js";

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
    mkdirSync(dirname(join(dir, name)), { recursive: true });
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
    expect(reason).toContain("--app-uses-local-data");
  });
});

describe("what counts as a hosted database", () => {
  it.each([
    ["MONGODB_URI", "mongodb+srv://u:p@cluster0.abcde.mongodb.net/app", "cluster0.abcde.mongodb.net"],
    ["MONGO", "mongodb://u:p@127.0.0.1:27017,db2.example.com:27017/app", "db2.example.com"],
    ["TURSO_DATABASE_URL", "libsql://app-me.turso.io", "app-me.turso.io"],
    ["NEON_DATABASE_URL", "postgres://u:p@ep-x.eu.aws.neon.tech/app", "ep-x.eu.aws.neon.tech"],
    ["STORE", "postgres://u:p@db.example.com/app", "db.example.com"],
    ["SPRING_DATASOURCE", "jdbc:postgresql://db.example.com:5432/app", "db.example.com"],
    ["DATABASE_URL", "postgres:///app?host=db.example.com", "db.example.com"],
    ["UPSTASH_REDIS_REST_URL", "https://eu1-x.upstash.io", "eu1-x.upstash.io"],
    ["NEXT_PUBLIC_CONVEX_URL", "https://happy-cat-1.convex.cloud", "happy-cat-1.convex.cloud"],
    ["VITE_API", "https://abcdefgh.supabase.co", "abcdefgh.supabase.co"],
    ["PGHOST", "db.example.com", "db.example.com"],
    ["DB_HOST", "10.0.0.5:5432", "10.0.0.5"],
    ["DATABASE_URL", "Server=tcp:x.database.windows.net,1433;Database=app", "x.database.windows.net"],
  ])("%s=%s", (variable, value, host) => {
    expect(remoteDataHost(variable, value)).toBe(host);
  });

  it.each([
    ["DATABASE_URL", "file:./dev.db"],
    ["DATABASE_URL", "postgres://postgres:postgres@localhost:5432/app"],
    ["DATABASE_URL", "postgres:///app?host=/var/run/postgresql"],
    ["MONGODB_URI", "mongodb://127.0.0.1:27017,localhost:27018/app"],
    ["REDIS_URL", "redis://[::1]:6379"],
    ["PGHOST", "/var/run/postgresql"],
    ["PGHOST", "127.0.0.1"],
    ["NEXT_PUBLIC_SITE_URL", "https://example.com"],
    ["STRIPE_API_URL", "https://api.stripe.com"],
    ["SUPABASE_AUTH_REDIRECT_URL", "https://example.com/callback"],
    ["DB_NAME", "app"],
  ])("not %s=%s", (variable, value) => {
    expect(remoteDataHost(variable, value)).toBeUndefined();
  });

  it("counts a Firebase project unless its emulator is in use", () => {
    const id = "NEXT_PUBLIC_FIREBASE_PROJECT_ID=my-app\n";
    expect(remoteDataSettings(app({ ".env.local": id }))).toHaveLength(1);
    expect(remoteDataSettings(app({ ".env.local": `${id}FIRESTORE_EMULATOR_HOST=127.0.0.1:8080\n` }))).toEqual([]);
    expect(remoteDataSettings(app({ ".env.local": "FIREBASE_PROJECT_ID=demo-app\n" }))).toEqual([]);
  });

  it("doesn't let a local override win for a plain Node server, which reads only .env", () => {
    const files = {
      ".env": "DATABASE_URL=postgres://u:p@db.example.com/app\n",
      ".env.development.local": "DATABASE_URL=postgres://127.0.0.1/app\n",
    };
    const plain = JSON.stringify({ dependencies: { express: "5" } });
    const next = JSON.stringify({ dependencies: { next: "16" } });
    expect(remoteDataSettings(app({ ...files, "package.json": plain }))).toHaveLength(1);
    expect(remoteDataSettings(app({ ...files, "package.json": next }))).toEqual([]);
  });

  it("reads a server folder's settings, and a repository's own above the app", () => {
    const remote = "DATABASE_URL=postgres://u:p@db.example.com/app\n";
    expect(remoteDataSettings(app({ "server/.env": remote }))[0]?.file).toBe(join("server", ".env"));
    const repo = app({ ".git/HEAD": "ref: refs/heads/main\n", ".env": remote, "apps/web/package.json": "{}" });
    expect(remoteDataSettings(join(repo, "apps", "web"))[0]?.file).toBe(join("..", "..", ".env"));
  });

  it("counts the environment, but not a value there that came from an overridden file", () => {
    const hosted = "postgres://u:p@db.example.com/app";
    expect(remoteDataSettings(app({}), { DATABASE_URL: hosted })[0]?.file).toBe("the environment");
    const dir = app({
      ".env": `DATABASE_URL=${hosted}\n`,
      ".env.local": "DATABASE_URL=postgres://127.0.0.1/app\n",
    });
    expect(remoteDataSettings(dir, { DATABASE_URL: hosted })).toEqual([]);
  });
});

describe("which contracts call the app", () => {
  const calls = (...rules: { type: string; request?: string }[]) => contractCallsApp({ rules });

  it("counts every rule that goes through the app", () => {
    for (const type of ["route_auth", "route_isolation", "ownership", "webhook_signature", "private_content"]) {
      expect(calls({ type }), type).toBe(true);
    }
    expect(calls({ type: "isolation" }, { type: "private" }, { type: "tls" })).toBe(false);
    expect(calls({ type: "check", request: "GET /api/invoices/{vr_a.id}" })).toBe(true);
    expect(calls({ type: "check", request: "PATCH supabase:/rest/v1/receipts" })).toBe(false);
  });

  it("counts a routes: block with no rule of its own, and a type it has never heard of", () => {
    expect(contractCallsApp({ rules: [], routes: { private: ["POST /api/notes"] } })).toBe(true);
    expect(calls({ type: "something_new" })).toBe(true);
  });
});
