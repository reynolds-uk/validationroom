import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverAppFromSource } from "./index.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("discoverAppFromSource", () => {
  it("builds a model with no tables, views or buckets, and contacts nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-source-"));
    dirs.push(dir);
    mkdirSync(join(dir, "app", "api", "notes"), { recursive: true });
    writeFileSync(
      join(dir, "app", "api", "notes", "route.ts"),
      "export async function GET() { return new Response('ok'); }\n",
    );
    const model = discoverAppFromSource(dir);
    expect(model.tables).toEqual([]);
    expect(model.storage_buckets).toEqual([]);
    expect(model.views).toBeUndefined();
    expect(model.functions).toBeUndefined();
    expect(model.api_routes.map((route) => route.path)).toEqual(["/api/notes"]);
  });

  it("gives an empty route list for a folder with no routes", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-source-"));
    dirs.push(dir);
    expect(discoverAppFromSource(dir).api_routes).toEqual([]);
  });
});
