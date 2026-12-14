import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverServerFunctions, serverFunctionsIn } from "./server-functions.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("serverFunctionsIn", () => {
  it("reads the name and method of each definition", () => {
    const source = `
      import { createServerFn } from "@tanstack/react-start";
      export const getNotes = createServerFn().handler(async () => []);
      export const saveNote = createServerFn({ method: "POST" })
        .inputValidator((data: { text: string }) => data)
        .handler(async ({ data }) => data);
      const internal = createServerFn({ method: 'GET' }).handler(async () => 1);
      // const example = createServerFn().handler(...)
      /* export const old = createServerFn({ method: "POST" }) */
    `;
    expect(serverFunctionsIn(source)).toEqual([
      { name: "getNotes", method: "GET" },
      { name: "saveNote", method: "POST" },
      { name: "internal", method: "GET" },
    ]);
    expect(serverFunctionsIn("const x = createServer();")).toEqual([]);
  });
});

describe("discoverServerFunctions", () => {
  it("finds them under src, with the file, and skips tests and node_modules", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-serverfn-"));
    dirs.push(dir);
    mkdirSync(join(dir, "src", "lib"), { recursive: true });
    mkdirSync(join(dir, "src", "node_modules", "x"), { recursive: true });
    writeFileSync(join(dir, "src", "lib", "notes.ts"), 'export const saveNote = createServerFn({ method: "POST" }).handler(async () => 1);\n');
    writeFileSync(join(dir, "src", "lib", "notes.test.ts"), "const t = createServerFn().handler(async () => 1);\n");
    writeFileSync(join(dir, "src", "node_modules", "x", "a.js"), "const t = createServerFn().handler(async () => 1);\n");
    writeFileSync(join(dir, "src", "plain.ts"), "export const a = 1;\n");
    expect(discoverServerFunctions(dir)).toEqual([{ name: "saveNote", method: "POST", file: "src/lib/notes.ts" }]);
    expect(discoverServerFunctions(join(dir, "nothing"))).toEqual([]);
  });
});
