import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { runDemo } from "./demo-command.js";
import { makeStyle } from "./style.js";

const leftovers = () => readdirSync(tmpdir()).filter((name) => name.startsWith("validationroom-demo-"));

async function demo(pause?: (question: string) => Promise<boolean>) {
  const lines: string[] = [];
  const code = await runDemo({
    write: (line) => lines.push(line),
    style: makeStyle(false),
    ...(pause === undefined ? {} : { pause }),
  });
  return { code, text: lines.join("\n") };
}

describe("the demo", () => {
  it("shows the notes closed, then open to a stranger, then closed again", async () => {
    const { code, text } = await demo();
    expect(code).toBe(0);
    const [, before = "", during = "", after = ""] = text.split(/^[123]\. .*$/m);
    expect(before).toContain("✓ Closed (1)  GET /api/notes");
    expect(during).toContain('-   return send(res, 401, { error: "sign in first" });');
    expect(during).toContain("GET /api/notes  answered with 1 item: id, text. It was closed before");
    expect(during).toContain("Paste this to the AI that builds your app:");
    expect(after).toContain("✓ Closed (1)  GET /api/notes");
    expect(after).toContain("npx validationroom map");
    expect(leftovers()).toEqual([]);
  }, 30_000);

  it("waits before each change, and stops when asked to", async () => {
    const asked: string[] = [];
    const { code, text } = await demo((question) => {
      asked.push(question);
      return Promise.resolve(asked.length < 2);
    });
    expect(code).toBe(0);
    expect(asked).toEqual([
      "Press Enter to take the sign-in check out, as an AI's edit might.",
      "Press Enter to put the check back.",
    ]);
    expect(text).toContain("It was closed before");
    expect(text).not.toContain("3. The check goes back");
    expect(leftovers()).toEqual([]);
  }, 30_000);
});
