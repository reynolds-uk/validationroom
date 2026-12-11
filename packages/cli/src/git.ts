import { execFileSync } from "node:child_process";

function git(args: string[], cwd: string): string | undefined {
  try {
    const output = execFileSync("git", args, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return output.length === 0 ? undefined : output;
  } catch {
    return undefined;
  }
}

/**
 * Turns an origin remote URL into `host/owner/repo`. Handles the ssh form
 * (`git@host:owner/repo.git`) and the http(s) form, with or without `.git`.
 */
export function parseRemoteUrl(remote: string): string | undefined {
  const ssh = /^git@([^:]+):(.+?)(?:\.git)?$/.exec(remote);
  if (ssh?.[1] !== undefined && ssh[2] !== undefined) {
    return `${ssh[1]}/${ssh[2]}`;
  }

  const http = /^https?:\/\/([^/]+)\/(.+?)(?:\.git)?$/.exec(remote);
  if (http?.[1] !== undefined && http[2] !== undefined) {
    return `${http[1]}/${http[2]}`;
  }

  return undefined;
}

/** `github.com/owner/repo` from the origin remote, or undefined. */
export function gitRepo(cwd: string): string | undefined {
  const remote = git(["config", "--get", "remote.origin.url"], cwd);
  return remote === undefined ? undefined : parseRemoteUrl(remote);
}

export function gitCommit(cwd: string): string | undefined {
  return git(["rev-parse", "HEAD"], cwd);
}
