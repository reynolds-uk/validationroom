import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The demo as it is published: the built CLI, in an empty folder, with the
// app's files taken from the package. Runs with VR_TRANSCRIPT=1 after a build.

describe.skipIf(process.env["VR_TRANSCRIPT"] !== "1")("the built demo", () => {
  it("runs from an empty folder and leaves nothing in it", () => {
    const folder = mkdtempSync(join(tmpdir(), "vr-empty-"));
    try {
      const done = spawnSync(process.execPath, [resolve("packages/cli/dist/cli.js"), "demo"], {
        cwd: folder,
        encoding: "utf-8",
      });
      expect(done.stderr).toBe("");
      expect(done.status).toBe(0);
      expect(done.stdout).toContain("Opened up since the last map (1)");
      expect(readdirSync(folder)).toEqual([]);
      expect(readdirSync(resolve("packages/cli/dist/demo")).sort()).toEqual(["server.js", "validationroom.map.json"]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);
});
