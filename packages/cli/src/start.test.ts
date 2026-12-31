import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RebuildResult } from "@validationroom/core";
import {
  ownFolder,
  afterStart,
  defaultProjectId,
  describeRebuild,
  missingObjects,
  readLocalCopy,
  startLocalCopy,
  workFolder,
  type StartDeps,
  type StartExec,
} from "./start.js";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-start-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const DB_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

function app(): string {
  const folder = tempDir();
  mkdirSync(join(folder, "supabase", "migrations"), { recursive: true });
  mkdirSync(join(folder, "supabase", "functions", "hello"), { recursive: true });
  mkdirSync(join(folder, "supabase", ".temp"), { recursive: true });
  writeFileSync(join(folder, "supabase", "config.toml"), 'project_id = "expenses"\n');
  writeFileSync(join(folder, "supabase", "seed.sql"), "insert into t values (1);\n");
  writeFileSync(join(folder, "supabase", "functions", "hello", "index.ts"), "export {};\n");
  writeFileSync(join(folder, "supabase", ".temp", "postgres-version"), "15\n");
  writeFileSync(
    join(folder, "supabase", "migrations", "20250101000000_init.sql"),
    "create table items (id uuid);\n",
  );
  return folder;
}

interface FakeExecOptions {
  docker?: boolean;
  running?: boolean;
  startOk?: boolean[];
}

function fakeExec(shown: string[], options: FakeExecOptions = {}): StartExec {
  const results = [...(options.startOk ?? [true])];
  return {
    capture: (command, args) => {
      if (command === "docker") return options.docker === false ? undefined : "27";
      if (command === "supabase" && args[0] === "status") return options.running === true ? "API_URL=x" : undefined;
      return undefined;
    },
    show: (command, args) => {
      shown.push(`${command} ${args.join(" ")}`);
      if (command === "supabase" && args[0] === "start") return results.shift() ?? false;
      return true;
    },
  };
}

const RESULT: RebuildResult = {
  files: ["001.sql", "002.sql", "003.sql"],
  clean: 1,
  statements: 4,
  steps: [
    { file: "002.sql", statement: 2, kind: "INSERT", table: "public.user_roles", outcome: "skipped_data", code: "23503", error: "fk" },
    { file: "002.sql", statement: 3, kind: "CREATE POLICY", table: "public.items", outcome: "skipped_exists", code: "42710", error: "exists" },
    { file: "003.sql", statement: 1, kind: "ALTER TABLE", table: "storage.objects", outcome: "skipped_not_allowed", code: "42501", error: "owner" },
    { file: "003.sql", statement: 2, kind: "CREATE POLICY", table: "public.profiles", outcome: "applied_late" },
    { file: "003.sql", statement: 4, kind: "CREATE TRIGGER", table: "auth.users", outcome: "skipped_superseded", code: "42P01", error: "gone" },
    { file: "003.sql", statement: 3, kind: "CREATE POLICY", table: "public.dash", outcome: "not_applied", code: "42P01", error: "missing" },
  ],
};

function deps(root: string, result: RebuildResult = RESULT, seen: string[] = []): StartDeps {
  return {
    workRoot: root,
    status: () => ({ apiUrl: "http://127.0.0.1:54321", dbUrl: DB_URL }),
    rebuild: async (options) => {
      seen.push(options.dbUrl, options.migrationsDir);
      return result;
    },
    now: () => new Date("2026-12-12T12:00:00Z"),
  };
}

describe("startLocalCopy", () => {
  it("starts Supabase from a copy without migrations or seed files, then rebuilds and records it", async () => {
    const folder = app();
    const root = tempDir();
    const shown: string[] = [];
    const lines: string[] = [];
    const seen: string[] = [];

    const ok = await startLocalCopy(folder, (line) => lines.push(line), undefined, fakeExec(shown), deps(root, RESULT, seen));

    expect(ok).toBe(true);
    const work = workFolder(folder, root);
    expect(shown).toEqual([`supabase start --workdir ${work}`]);
    expect(existsSync(join(work, "supabase", "config.toml"))).toBe(true);
    expect(existsSync(join(work, "supabase", "functions", "hello", "index.ts"))).toBe(true);
    expect(existsSync(join(work, "supabase", "migrations"))).toBe(false);
    expect(existsSync(join(work, "supabase", "seed.sql"))).toBe(false);
    expect(existsSync(join(work, "supabase", ".temp"))).toBe(false);
    expect(seen).toEqual([DB_URL, join(folder, "supabase", "migrations")]);

    const text = lines.join("\n");
    expect(text).toContain("Building its database from 1 migration…");
    expect(text).toContain("1 of 3 migrations applied as written.");
    expect(text).toContain("public.dash, public.items, public.profiles");

    const record = readLocalCopy(folder);
    expect(record).toMatchObject({
      builtAt: "2026-12-12T12:00:00.000Z",
      migrations: 3,
      clean: 1,
      tablesThatMayDiffer: ["public.dash", "public.items", "public.profiles"],
    });
    expect(record?.steps).toHaveLength(6);
    // The app's own files are left alone.
    expect(readFileSync(join(folder, "supabase", "seed.sql"), "utf-8")).toContain("insert");
  });

  it("names the copy's project after the app's folder when the app has no config.toml", async () => {
    const folder = app();
    rmSync(join(folder, "supabase", "config.toml"));
    const root = tempDir();
    expect(await startLocalCopy(folder, () => undefined, undefined, fakeExec([]), deps(root))).toBe(true);
    const config = readFileSync(join(workFolder(folder, root), "supabase", "config.toml"), "utf-8");
    expect(config).toBe(`project_id = "${defaultProjectId(folder)}"\n`);
    expect(defaultProjectId("/work/my app (2)")).toBe("my_app__2_");
    expect(existsSync(join(folder, "supabase", "config.toml"))).toBe(false);
  });

  it("uses a Supabase that's already running as it is", async () => {
    const lines: string[] = [];
    const shown: string[] = [];
    const ok = await startLocalCopy(app(), (line) => lines.push(line), undefined, fakeExec(shown, { running: true }), deps(tempDir()));
    expect(ok).toBe(true);
    expect(shown).toEqual([]);
    expect(lines[0]).toMatch(/already running/);
  });

  it("uses a database Supabase kept from last time as it is", async () => {
    const folder = app();
    const lines: string[] = [];
    const ok = await startLocalCopy(
      folder,
      (line) => lines.push(line),
      undefined,
      fakeExec([]),
      deps(tempDir(), { files: ["001.sql"], clean: 0, statements: 0, steps: [], reused: true }),
    );
    expect(ok).toBe(true);
    expect(lines.join("\n")).toMatch(/kept this app's database/);
    expect(readLocalCopy(folder)).toBeUndefined();
  });

  it("says what's missing before starting anything", async () => {
    const home = tempDir();
    const lines: string[] = [];
    expect(await startLocalCopy(home, (line) => lines.push(line), undefined, fakeExec([]), deps(tempDir()))).toBe(false);
    expect(lines[0]).toBe(`${home} isn't an app folder: there's no package.json, supabase folder or git repo in it.`);
    expect(lines.join("\n")).toContain("then type /repos");

    lines.length = 0;
    const noMigrations = tempDir();
    writeFileSync(join(noMigrations, "package.json"), "{}");
    mkdirSync(join(noMigrations, "supabase"));
    writeFileSync(join(noMigrations, "supabase", "config.toml"), "");
    expect(await startLocalCopy(noMigrations, (line) => lines.push(line), undefined, fakeExec([]), deps(tempDir()))).toBe(false);
    expect(lines[0]).toMatch(/no supabase\/migrations/);

    lines.length = 0;
    expect(await startLocalCopy(app(), (line) => lines.push(line), undefined, fakeExec([], { docker: false }), deps(tempDir()))).toBe(false);
    expect(lines[0]).toMatch(/Docker|OrbStack/);
  });

  it("starts nothing for an app with no Supabase, and says so", async () => {
    const folder = tempDir();
    writeFileSync(join(folder, "package.json"), "{}");
    const lines: string[] = [];
    const shown: string[] = [];
    expect(await startLocalCopy(folder, (line) => lines.push(line), undefined, fakeExec(shown), deps(tempDir()))).toBe(true);
    expect(lines.join("\n")).toContain(
      "This app doesn't use Supabase, so there's no database to start. Start your app, then run npx validationroom.",
    );
    expect(shown).toEqual([]);
  });

  it("names the app's own start command when package.json has one", async () => {
    for (const [scripts, command] of [
      [{ dev: "vite", start: "node server.js" }, "npm run dev"],
      [{ start: "node server.js" }, "npm start"],
    ] as const) {
      const folder = tempDir();
      writeFileSync(join(folder, "package.json"), JSON.stringify({ scripts }));
      const lines: string[] = [];
      await startLocalCopy(folder, (line) => lines.push(line), undefined, fakeExec([]), deps(tempDir()));
      expect(lines.join("\n")).toContain(`Start your app (${command}), then run npx validationroom.`);
    }
  });

  it("offers to stop other projects when start fails, and retries", async () => {
    const shown: string[] = [];
    const ok = await startLocalCopy(app(), () => undefined, async () => 0, fakeExec(shown, { startOk: [false, true] }), deps(tempDir()));
    expect(ok).toBe(true);
    expect(shown[1]).toBe("supabase stop --all");
  });

  it("gives up when start fails", async () => {
    const lines: string[] = [];
    const ok = await startLocalCopy(app(), (line) => lines.push(line), undefined, fakeExec([], { startOk: [false] }), deps(tempDir()));
    expect(ok).toBe(false);
    expect(lines.at(-1)).toMatch(/supabase start failed/);
  });

  it("stops when the database address can't be read", async () => {
    const lines: string[] = [];
    const ok = await startLocalCopy(app(), (line) => lines.push(line), undefined, fakeExec([]), {
      ...deps(tempDir()),
      status: () => ({ apiUrl: "http://127.0.0.1:54321" }),
    });
    expect(ok).toBe(false);
    expect(lines.at(-1)).toMatch(/database address/);
  });

  it("warns about migration problems it will work round", async () => {
    const folder = app();
    writeFileSync(
      join(folder, "supabase", "migrations", "20250102000000_roles.sql"),
      "insert into public.user_roles (user_id) values ('11111111-2222-3333-4444-555555555555');\n",
    );
    const lines: string[] = [];
    await startLocalCopy(folder, (line) => lines.push(line), undefined, fakeExec([]), deps(tempDir()));
    expect(lines[0]).toMatch(/^Heads up: supabase\/migrations\/20250102000000_roles\.sql inserts a row/);
    expect(lines[0]).toContain("ValidationRoom works round this locally");
  });
});

describe("describeRebuild", () => {
  it("says so plainly when everything applied", () => {
    expect(describeRebuild({ files: ["a", "b"], clean: 2, statements: 0, steps: [] })).toEqual([
      "All 2 migrations applied as written.",
    ]);
    expect(describeRebuild({ files: ["a"], clean: 1, statements: 0, steps: [] })).toEqual([
      "The migration applied as written.",
    ]);
  });

  it("uses the singular for one of each", () => {
    const text = describeRebuild({ ...RESULT, files: ["a"] }).join("\n");
    expect(text).toContain("1 row change was skipped");
    expect(text).toContain("1 statement was skipped because");
    expect(text).toContain("1 change was skipped that only Supabase may make");
    expect(text).toContain("because it needed something");
    expect(text).toContain("because it uses something");
    expect(text).toContain("1 statement was left out because a later migration drops or replaces what it creates.");
  });

  it("shortens a long list of tables", () => {
    const steps = Array.from({ length: 10 }, (_, index) => ({
      file: "a.sql",
      statement: index + 1,
      kind: "CREATE POLICY",
      table: `public.t${index}`,
      outcome: "not_applied" as const,
    }));
    const text = describeRebuild({ files: ["a.sql"], clean: 0, statements: 0, steps }).join("\n");
    expect(text).toContain("and 2 more");
    expect(text).toContain("10 statements couldn't be applied");
  });
});

describe("missingObjects", () => {
  it("names what the statements that never applied needed most", () => {
    const step = (error: string) => ({
      file: "a.sql",
      statement: 1,
      kind: "CREATE POLICY",
      outcome: "not_applied" as const,
      error,
    });
    const steps = [
      step('relation "public.profiles" does not exist'),
      step('relation "public.profiles" does not exist'),
      step('type "time_slot" does not exist'),
      step("function public.is_admin(uuid) does not exist"),
      step("function public.is_admin(uuid) does not exist"),
      step('schema "billing" does not exist'),
      step("syntax error at or near \"NOT\""),
      { ...step('relation "public.ignored" does not exist'), outcome: "applied_late" as const },
    ];
    expect(missingObjects(steps)).toEqual(["function public.is_admin", "table public.profiles", "schema billing"]);
    const text = describeRebuild({ files: ["a.sql"], clean: 0, statements: 0, steps }).join("\n");
    expect(text).toContain("Most of them need function public.is_admin, table public.profiles, schema billing, which no migration creates.");
  });
});

describe("readLocalCopy", () => {
  it("ignores a missing or malformed record", () => {
    const folder = tempDir();
    expect(readLocalCopy(folder)).toBeUndefined();
    mkdirSync(join(folder, ".validationroom"));
    writeFileSync(join(folder, ".validationroom", "local-copy.json"), "{}");
    expect(readLocalCopy(folder)).toBeUndefined();
  });
});

describe("afterStart", () => {
  it("says what comes next, so start doesn't end at a dead end", () => {
    const folder = tempDir();
    expect(afterStart(folder)).toEqual(["Next: draft the rules your app should follow: npx validationroom init"]);
    writeFileSync(join(folder, "validationroom.yaml"), "rules: []\n");
    writeFileSync(join(folder, ".env.local"), "NEXT_PUBLIC_SUPABASE_URL=https://abcdefgh.supabase.co\n");
    const lines = afterStart(folder);
    expect(lines[0]).toContain("npx validationroom use-local");
    expect(lines[1]).toBe("Next: start your app, then run: npx validationroom verify");
    writeFileSync(join(folder, "package.json"), JSON.stringify({ scripts: { dev: "next dev" }, dependencies: { "@supabase/supabase-js": "2.0.0" } }),
    );
    expect(afterStart(folder)[1]).toBe("Next: start your app (npm run dev), then run: npx validationroom verify");
  });
});

describe.skipIf(process.platform === "win32")("ownFolder", () => {
  it("makes a folder nobody else can read, and uses it again", () => {
    const root = mkdtempSync(join(tmpdir(), "vr-own-"));
    try {
      const path = join(root, "validationroom");
      ownFolder(path);
      ownFolder(path);
      expect(statSync(path).mode & 0o077).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("closes a folder that an earlier version left open", () => {
    const root = mkdtempSync(join(tmpdir(), "vr-own-"));
    try {
      const path = join(root, "validationroom");
      mkdirSync(path, { mode: 0o755 });
      ownFolder(path);
      expect(statSync(path).mode & 0o077).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("won't use a link somebody left there", () => {
    const root = mkdtempSync(join(tmpdir(), "vr-own-"));
    try {
      mkdirSync(join(root, "elsewhere"));
      symlinkSync(join(root, "elsewhere"), join(root, "validationroom"));
      expect(() => ownFolder(join(root, "validationroom"))).toThrow("belongs to somebody else");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
