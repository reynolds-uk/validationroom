import { describe, expect, it } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { AdvisoryContext, AdvisoryPlugin } from "./advisory.js";
import { runAdvisories } from "./advisory.js";
import { createReadOnlyQuery } from "./query.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const CONTEXT: AdvisoryContext = {
  query: async () => [],
};

function plugin(id: string, findings: AdvisoryPlugin["analyse"]): AdvisoryPlugin {
  return { id, version: "0.1.0", analyse: findings };
}

describe("runAdvisories", () => {
  it("returns findings as advisory items and lists the plugins", async () => {
    const result = await runAdvisories({
      model: MODEL,
      context: CONTEXT,
      plugins: [
        plugin("vr/hello", () => [{ id: "hello:one", detail: "One thing to look at." }]),
        plugin("vr/other", async () => [{ id: "other:two", detail: "Another thing." }]),
      ],
    });

    expect(result.items).toEqual([
      { rule: "hello:one", detail: "One thing to look at." },
      { rule: "other:two", detail: "Another thing." },
    ]);
    expect(result.plugins).toEqual([
      { id: "vr/hello", version: "0.1.0" },
      { id: "vr/other", version: "0.1.0" },
    ]);
  });

  it("turns a crashing plugin into one advisory note and keeps going", async () => {
    const result = await runAdvisories({
      model: MODEL,
      context: CONTEXT,
      plugins: [
        plugin("vr/crash", () => {
          throw new Error("no such relation");
        }),
        plugin("vr/ok", () => [{ id: "ok:one", detail: "Still ran." }]),
      ],
    });

    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.rule).toBe("vr/crash");
    expect(result.items[0]?.detail).toContain("could not run: no such relation");
    expect(result.items[1]?.rule).toBe("ok:one");
  });

  it("notes a plugin that returns the wrong shape", async () => {
    const bad = {
      id: "vr/bad",
      version: "0.1.0",
      analyse: () => "nope",
    } as unknown as AdvisoryPlugin;
    const result = await runAdvisories({ model: MODEL, context: CONTEXT, plugins: [bad] });

    expect(result.items).toEqual([
      {
        rule: "vr/bad",
        detail: "The advisory plugin returned something that is not a list of findings.",
      },
    ]);
  });

  it("skips malformed findings and exact duplicates", async () => {
    const result = await runAdvisories({
      model: MODEL,
      context: CONTEXT,
      plugins: [
        plugin("vr/hello", () => [
          { id: "hello:one", detail: "First." },
          { id: "hello:one", detail: "First." },
          { id: "", detail: "No id." },
          { id: "hello:empty", detail: "" },
        ]),
        plugin("vr/again", () => [{ id: "hello:one", detail: "First." }]),
      ],
    });

    expect(result.items).toEqual([{ rule: "hello:one", detail: "First." }]);
  });

  it("refuses a plugin id that is not namespaced, a bad version or a duplicate", async () => {
    const run = (plugins: AdvisoryPlugin[]) =>
      runAdvisories({ model: MODEL, context: CONTEXT, plugins });

    await expect(run([plugin("hello", () => [])])).rejects.toThrow("namespace/name");
    await expect(run([plugin("vr/hello", () => [])].map((p) => ({ ...p, version: "1" })))).rejects.toThrow(
      "x.y.z",
    );
    await expect(
      run([plugin("vr/hello", () => []), plugin("vr/hello", () => [])]),
    ).rejects.toThrow("registered twice");
  });
});

describe("createReadOnlyQuery", () => {
  it("refuses a database URL that is not loopback before connecting", () => {
    expect(() => createReadOnlyQuery("postgresql://user:secret@db.example.com:5432/postgres")).toThrow(
      /loopback/i,
    );
  });

  it("refuses an empty query", async () => {
    const query = createReadOnlyQuery("postgresql://postgres:postgres@127.0.0.1:54322/postgres");
    await expect(query("   ")).rejects.toThrow("empty");
  });
});
