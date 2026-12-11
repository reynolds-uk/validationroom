import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { gitRepo, parseRemoteUrl } from "./git.js";

describe("parseRemoteUrl", () => {
  it("reads the ssh form with and without .git", () => {
    expect(parseRemoteUrl("git@github.com:acme/expenses.git")).toBe("github.com/acme/expenses");
    expect(parseRemoteUrl("git@github.com:acme/expenses")).toBe("github.com/acme/expenses");
  });

  it("reads the http and https forms with and without .git", () => {
    expect(parseRemoteUrl("https://github.com/acme/expenses.git")).toBe("github.com/acme/expenses");
    expect(parseRemoteUrl("https://github.com/acme/expenses")).toBe("github.com/acme/expenses");
    expect(parseRemoteUrl("http://gitlab.example.com/team/app.git")).toBe(
      "gitlab.example.com/team/app",
    );
  });

  it("returns undefined for a remote it cannot read", () => {
    expect(parseRemoteUrl("file:///srv/git/app.git")).toBeUndefined();
    expect(parseRemoteUrl("not a url")).toBeUndefined();
  });
});

describe("gitRepo", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns undefined outside a git repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-git-"));
    dirs.push(dir);
    expect(gitRepo(dir)).toBeUndefined();
  });
});
