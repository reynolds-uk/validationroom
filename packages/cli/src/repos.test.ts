import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchRepo, listRepos, parseGhRepos, runReposCommand, startSupabase, type Exec } from "./repos.js";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-repos-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const GH_JSON = JSON.stringify([
  { nameWithOwner: "me/old", isPrivate: false, pushedAt: "2026-01-01T00:00:00Z", description: "" },
  { nameWithOwner: "me/new", isPrivate: true, pushedAt: "2026-12-01T00:00:00Z", description: "x" },
]);

function fakeExec(overrides: Partial<Record<string, string | undefined>> = {}, shown: string[] = []): Exec {
  return {
    capture: (command, args) => {
      const key = `${command} ${args[0] ?? ""}`;
      return key in overrides ? overrides[key] : undefined;
    },
    show: (command, args, cwd) => {
      shown.push(`${command} ${args.join(" ")}`);
      if (command === "gh" && args[0] === "repo" && args[1] === "clone") {
        const folder = args[3] ?? "";
        mkdirSync(join(folder, ".git"), { recursive: true });
        mkdirSync(join(folder, "supabase", "migrations"), { recursive: true });
        writeFileSync(join(folder, "supabase", "config.toml"), 'project_id = "test"\n');
      }
      return cwd !== "fail";
    },
  };
}

describe("repos", () => {
  it("reads gh's list, newest first", async () => {
    const repos = await listRepos({}, fakeExec({ "gh repo": GH_JSON }));
    expect(Array.isArray(repos) && repos.map((repo) => repo.name)).toEqual(["me/new", "me/old"]);
  });

  it("asks for a GitHub login when there is neither gh nor a token", async () => {
    expect(await listRepos({}, fakeExec())).toMatch(/gh auth login/);
  });

  it("reads the API's shape too", () => {
    expect(parseGhRepos(JSON.stringify([{ full_name: "a/b", private: true, pushed_at: "x" }]))).toEqual([
      { name: "a/b", private: true, pushedAt: "x", description: "" },
    ]);
  });

  it("clones the chosen repo, starts its Supabase and returns the folder", async () => {
    const reposDir = tempDir();
    const shown: string[] = [];
    const lines: string[] = [];
    const exec = fakeExec(
      { "gh repo": GH_JSON, "gh --version": "gh 2", "docker info": "27" },
      shown,
    );
    const folder = await runReposCommand(
      ["repos"],
      { VR_REPOS_DIR: reposDir },
      (line) => lines.push(line),
      async () => 0,
      exec,
      {
        workRoot: tempDir(),
        status: () => ({ apiUrl: "http://127.0.0.1:54321", dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres" }),
        rebuild: async () => ({ files: [], clean: 0, statements: 0, steps: [] }),
      },
    );
    expect(folder).toBe(join(reposDir, "me", "new"));
    expect(shown[0]).toContain("gh repo clone me/new");
    expect(shown.some((line) => line.startsWith("supabase start --workdir "))).toBe(true);
    expect(lines.join("\n")).toContain("Next: /init, then /verify.");
  });

  it("refuses a repo without migrations", async () => {
    const lines: string[] = [];
    const clone = tempDir();
    mkdirSync(join(clone, ".git"));
    const ok = await startSupabase(clone, (line) => lines.push(line), undefined, fakeExec());
    expect(ok).toBe(false);
    expect(lines[0]).toMatch(/no supabase\/migrations/);
  });

  it("rejects a name that isn't owner/repo", async () => {
    const lines: string[] = [];
    await runReposCommand(["repos", "../etc"], {}, (line) => lines.push(line), undefined, fakeExec());
    expect(lines[0]).toMatch(/isn't an owner\/repo name/);
  });

  it("lists repos with a token when there's no gh, newest first", async () => {
    const calls: { url: string; auth: string | undefined }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), auth: (init?.headers as Record<string, string>)["Authorization"] });
      return new Response(
        JSON.stringify([
          { full_name: "a/old", private: false, pushed_at: "2025-01-01" },
          { full_name: "a/new", private: true, pushed_at: "2026-01-01" },
          { nope: true },
          null,
        ]),
      );
    }) as typeof fetch;
    const repos = await listRepos({ GITHUB_TOKEN: "test-token" }, fakeExec(), fetchImpl);
    expect(Array.isArray(repos) && repos.map((repo) => repo.name)).toEqual(["a/new", "a/old"]);
    expect(calls[0]?.auth).toBe("Bearer test-token");

    const refused = (async () => new Response("", { status: 401 })) as typeof fetch;
    expect(await listRepos({ GH_TOKEN: "test-token" }, fakeExec(), refused)).toBe(
      "GitHub refused the token (HTTP 401).",
    );
    expect(parseGhRepos("{}")).toEqual([]);
  });

  it("prints the list when there's no way to choose, and says when there are none", async () => {
    const lines: string[] = [];
    await runReposCommand(["repos"], {}, (line) => lines.push(line), undefined, fakeExec({ "gh repo": GH_JSON }));
    expect(lines).toEqual(["me/new (private)", "me/old", "Open one with: validationroom repos owner/name"]);

    lines.length = 0;
    await runReposCommand(["repos"], {}, (line) => lines.push(line), undefined, fakeExec({ "gh repo": "[]" }));
    expect(lines).toEqual(["No repos found for this GitHub login."]);

    lines.length = 0;
    await runReposCommand(["repos"], {}, (line) => lines.push(line), undefined, fakeExec());
    expect(lines[0]).toMatch(/Sign in to GitHub/);
  });

  it("does nothing when the choice is cancelled", async () => {
    const shown: string[] = [];
    const folder = await runReposCommand(
      ["repos"],
      {},
      () => undefined,
      async () => undefined,
      fakeExec({ "gh repo": GH_JSON }, shown),
    );
    expect(folder).toBeUndefined();
    expect(shown).toEqual([]);
  });

  it("updates a repo it already has, and clones with git and a token when there's no gh", () => {
    const reposDir = tempDir();
    mkdirSync(join(reposDir, "me", "app", ".git"), { recursive: true });
    const shown: string[] = [];
    const lines: string[] = [];
    expect(fetchRepo("me/app", { VR_REPOS_DIR: reposDir }, (line) => lines.push(line), fakeExec({}, shown))).toBe(
      join(reposDir, "me", "app"),
    );
    expect(shown).toEqual(["git pull --ff-only --quiet"]);

    shown.length = 0;
    fetchRepo("me/other", { VR_REPOS_DIR: reposDir, GITHUB_TOKEN: "test-token" }, () => undefined, fakeExec({}, shown));
    expect(shown[0]).toContain("git -c http.extraHeader=Authorization: Bearer test-token clone");
    expect(shown[0]).toContain("https://github.com/me/other.git");
  });

  it("says when a clone fails, or Supabase doesn't start", async () => {
    const lines: string[] = [];
    const failing: Exec = { capture: () => undefined, show: () => false };
    expect(fetchRepo("me/app", { VR_REPOS_DIR: tempDir() }, (line) => lines.push(line), failing)).toBeUndefined();
    expect(lines.at(-1)).toBe("Couldn't clone me/app.");

    const reposDir = tempDir();
    lines.length = 0;
    const folder = await runReposCommand(
      ["repos", "me/new"],
      { VR_REPOS_DIR: reposDir },
      (line) => lines.push(line),
      undefined,
      fakeExec({ "gh --version": "gh 2" }),
    );
    expect(folder).toBe(join(reposDir, "me", "new"));
    expect(lines.at(-1)).toMatch(/but its local Supabase isn't running/);
  });
});
