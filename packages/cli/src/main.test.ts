import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { main } from "./main.js";

function capture() {
  const lines: string[] = [];
  return { lines, write: (line: string) => lines.push(line) };
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("main", () => {
  it("prints the usage when there is no command", async () => {
    const out = capture();
    expect(await main([], {}, out.write)).toBe(0);
    expect(out.lines.join("\n")).toMatch(/Usage:/);
  });

  it("rejects an unknown command with the usage", async () => {
    const out = capture();
    expect(await main(["frobnicate"], {}, out.write, out.write)).toBe(2);
    expect(out.lines.join("\n")).toMatch(/unknown command "frobnicate"/);
    expect(out.lines.join("\n")).toMatch(/Usage:/);
  });

  it("asks for a receipt when publish has none", async () => {
    const out = capture();
    expect(await main(["publish"], {}, out.write, out.write)).toBe(2);
    expect(out.lines.join("\n")).toMatch(/--receipt/);
  });

  it("reads the receipt path from VALIDATIONROOM_RECEIPT", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-main-"));
    dirs.push(dir);
    const missing = join(dir, "receipt.dsse.json");

    const out = capture();
    const code = await main(["publish"], { VALIDATIONROOM_RECEIPT: missing }, out.write, out.write);

    expect(code).toBe(2);
    expect(out.lines.join("\n")).toContain(missing);
  });
});
