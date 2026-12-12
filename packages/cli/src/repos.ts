import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Env } from "./credentials.js";
import type { Choose } from "./shell.js";
import { startLocalCopy, type StartDeps } from "./start.js";

// Pick one of your GitHub repos, clone it, start its local Supabase and test it,
// without cd-ing anywhere or copying keys. Uses the gh CLI's login when there is
// one, else GITHUB_TOKEN. Nothing is ever pushed back.

type Write = (line: string) => void;

export interface Exec {
  /** Runs a command quietly and returns stdout, or undefined on failure. */
  capture: (command: string, args: string[], cwd?: string) => string | undefined;
  /** Runs a command with its output shown. Returns true on success. */
  show: (command: string, args: string[], cwd?: string) => boolean;
}

/**
 * Like realExec, but nothing reaches this process's stdout or stderr: for the
 * MCP server, whose stdout carries the protocol.
 */
export const quietExec: Exec = {
  capture: (command, args, cwd) => realExec.capture(command, args, cwd),
  show(command, args, cwd) {
    const result = spawnSync(command, args, {
      cwd,
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 15 * 60_000,
    });
    return result.status === 0;
  },
};

export const realExec: Exec = {
  capture(command, args, cwd) {
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
    });
    return result.status === 0 ? result.stdout : undefined;
  },
  show(command, args, cwd) {
    const result = spawnSync(command, args, { cwd, stdio: "inherit" });
    return result.status === 0;
  },
};

export interface Repo {
  name: string;
  private: boolean;
  pushedAt: string;
  description: string;
}

export function reposDir(env: Env): string {
  return env["VR_REPOS_DIR"] || join(env["HOME"] || homedir(), ".validationroom", "repos");
}

function githubToken(env: Env): string | undefined {
  return env["GITHUB_TOKEN"] || env["GH_TOKEN"] || undefined;
}

export function parseGhRepos(json: string): Repo[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }
    const record = item as Record<string, unknown>;
    const name = record["nameWithOwner"] ?? record["full_name"];
    if (typeof name !== "string") {
      return [];
    }
    return [
      {
        name,
        private: record["isPrivate"] === true || record["private"] === true,
        pushedAt: String(record["pushedAt"] ?? record["pushed_at"] ?? ""),
        description: typeof record["description"] === "string" ? record["description"] : "",
      },
    ];
  });
}

export async function listRepos(
  env: Env,
  exec: Exec = realExec,
  fetchImpl: typeof fetch = fetch,
): Promise<Repo[] | string> {
  const viaGh = exec.capture("gh", [
    "repo",
    "list",
    "--limit",
    "100",
    "--json",
    "nameWithOwner,isPrivate,pushedAt,description",
  ]);
  if (viaGh !== undefined) {
    return sortRepos(parseGhRepos(viaGh));
  }
  const token = githubToken(env);
  if (token === undefined) {
    return (
      "Sign in to GitHub first: install the GitHub CLI (brew install gh) and run gh auth login. " +
      "Or set GITHUB_TOKEN."
    );
  }
  const response = await fetchImpl("https://api.github.com/user/repos?per_page=100&sort=pushed", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  });
  if (!response.ok) {
    return `GitHub refused the token (HTTP ${response.status}).`;
  }
  return sortRepos(parseGhRepos(await response.text()));
}

function sortRepos(repos: Repo[]): Repo[] {
  return [...repos].sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
}

/** Clones or updates the repo and returns its folder. */
export function fetchRepo(
  name: string,
  env: Env,
  write: Write,
  exec: Exec = realExec,
): string | undefined {
  // Each part must start with a letter, digit or underscore, so "..", "." and
  // dot-led names can't walk out of the repos folder.
  if (!/^[A-Za-z0-9_][\w.-]*\/[A-Za-z0-9_][\w.-]*$/.test(name) || name.includes("..")) {
    write(`"${name}" isn't an owner/repo name.`);
    return undefined;
  }
  const folder = join(reposDir(env), ...name.split("/"));
  if (existsSync(join(folder, ".git"))) {
    write(`Updating ${name}…`);
    exec.show("git", ["pull", "--ff-only", "--quiet"], folder);
    return folder;
  }
  mkdirSync(join(folder, ".."), { recursive: true });
  write(`Cloning ${name}…`);
  const cloned =
    exec.capture("gh", ["--version"]) !== undefined
      ? exec.show("gh", ["repo", "clone", name, folder, "--", "--depth", "1", "--quiet"])
      : exec.show("git", [
          ...(githubToken(env) === undefined
            ? []
            : ["-c", `http.extraHeader=Authorization: Bearer ${githubToken(env) ?? ""}`]),
          "clone",
          "--depth",
          "1",
          "--quiet",
          `https://github.com/${name}.git`,
          folder,
        ]);
  if (!cloned) {
    write(`Couldn't clone ${name}.`);
    return undefined;
  }
  return folder;
}

/**
 * Starts the repo's local Supabase and builds its database from its
 * migrations, working round the ones that don't replay cleanly (start.ts).
 */
export async function startSupabase(
  folder: string,
  write: Write,
  choose: Choose | undefined,
  exec: Exec = realExec,
  deps: StartDeps = {},
): Promise<boolean> {
  return startLocalCopy(folder, write, choose, exec, deps);
}

/**
 * `validationroom repos` lists repos; `validationroom repos owner/name` opens
 * one. In the shell, a number picks from the list. Returns the folder.
 */
export async function runReposCommand(
  argv: string[],
  env: Env,
  write: Write,
  choose?: Choose,
  exec: Exec = realExec,
  deps: StartDeps = {},
): Promise<string | undefined> {
  let name = argv[1];
  if (name === undefined) {
    const repos = await listRepos(env, exec);
    if (typeof repos === "string") {
      write(repos);
      return undefined;
    }
    if (repos.length === 0) {
      write("No repos found for this GitHub login.");
      return undefined;
    }
    const shown = repos.slice(0, 30);
    if (choose === undefined) {
      for (const repo of shown) {
        write(`${repo.name}${repo.private ? " (private)" : ""}`);
      }
      write("Open one with: validationroom repos owner/name");
      return undefined;
    }
    const index = await choose(
      "Which repo? (number, Enter to cancel)",
      shown.map((repo) => `${repo.name}${repo.private ? "  private" : ""}`),
    );
    name = index === undefined ? undefined : shown[index]?.name;
    if (name === undefined) {
      return undefined;
    }
  }

  const folder = fetchRepo(name, env, write, exec);
  if (folder === undefined) {
    return undefined;
  }
  const started = await startSupabase(folder, write, choose, exec, deps);
  write(
    started
      ? `Ready: ${folder}. Next: /init, then /verify.`
      : `Cloned to ${folder}, but its local Supabase isn't running.`,
  );
  return folder;
}
