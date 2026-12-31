import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readTextFile } from "./read-text.js";

const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-read-"));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  folders.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("readTextFile", () => {
  it("reads a file up to the limit, and nothing past it", () => {
    const path = join(folder(), "a.ts");
    writeFileSync(path, "héllo");
    expect(readTextFile(path, 6)).toBe("héllo");
    expect(readTextFile(path, 5)).toBe(undefined);
  });

  it("leaves out a folder and a file that isn't there", () => {
    const dir = folder();
    expect(readTextFile(dir, 100)).toBe(undefined);
    expect(readTextFile(join(dir, "none"), 100)).toBe(undefined);
  });

  it.skipIf(process.platform === "win32")("doesn't wait on a pipe", () => {
    const path = join(folder(), "pipe.ts");
    execFileSync("mkfifo", [path]);
    expect(readTextFile(path, 100)).toBe(undefined);
  });
});
