import { describe, expect, it } from "vitest";
import { forShell } from "./shell-words.js";

describe("forShell", () => {
  it("turns command-line advice into slash commands", () => {
    expect(forShell("Run: npx validationroom start  (in your app's folder)")).toBe("Type /start");
    expect(forShell("See it with: validationroom passport")).toBe("See it with: /passport");
    expect(forShell("Run validationroom and type /connect, or add ANTHROPIC_API_KEY to .env.")).toBe(
      "Type /connect, or add ANTHROPIC_API_KEY to .env.",
    );
  });

  it("leaves file names, links and the product name alone", () => {
    for (const line of [
      "validationroom.yaml found",
      "Docs: https://validationroom.com/docs",
      "ValidationRoom verify: expenses",
      "Run npx validationroom and see",
    ]) {
      expect(forShell(line)).toBe(line);
    }
  });
});
