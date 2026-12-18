import { describe, expect, it } from "vitest";
import { MENU_HINT, menuLines, menuStep, menuWindow, runMenu, type MenuKey } from "./menu.js";

const state = (index: number, count = 4) => ({ index, count });

describe("menuStep", () => {
  it("moves with the arrows, j and k, and wraps at either end", () => {
    expect(menuStep(state(0), { name: "down" })).toEqual({ kind: "move", index: 1 });
    expect(menuStep(state(3), { name: "down" })).toEqual({ kind: "move", index: 0 });
    expect(menuStep(state(0), { name: "up" })).toEqual({ kind: "move", index: 3 });
    expect(menuStep(state(1), { name: "k", sequence: "k" })).toEqual({ kind: "move", index: 0 });
    expect(menuStep(state(1), { name: "j", sequence: "j" })).toEqual({ kind: "move", index: 2 });
  });

  it("chooses with Enter, or straight away with a number", () => {
    expect(menuStep(state(2), { name: "return" })).toEqual({ kind: "choose", index: 2 });
    expect(menuStep(state(0), { sequence: "3" })).toEqual({ kind: "choose", index: 2 });
    // A number past the end of the list does nothing.
    expect(menuStep(state(0), { sequence: "9" })).toEqual({ kind: "ignore" });
  });

  it("leaves with Esc, q or Ctrl-C, and ignores any other key", () => {
    expect(menuStep(state(1), { name: "escape" })).toEqual({ kind: "cancel" });
    expect(menuStep(state(1), { name: "q", sequence: "q" })).toEqual({ kind: "cancel" });
    expect(menuStep(state(1), { name: "c", ctrl: true })).toEqual({ kind: "cancel" });
    expect(menuStep(state(1), { name: "x", sequence: "x" })).toEqual({ kind: "ignore" });
    expect(menuStep(state(0, 0), { name: "return" })).toEqual({ kind: "cancel" });
  });
});

describe("menuLines", () => {
  it("points at the current line", () => {
    expect(menuLines(["Anthropic", "OpenAI"], 1)).toEqual(["    Anthropic", "  › OpenAI"]);
  });
});

function terminal() {
  let listener: ((key: MenuKey) => void) | undefined;
  const shown: string[] = [];
  return {
    shown,
    press: (key: MenuKey) => listener?.(key),
    listening: () => listener !== undefined,
    terminal: {
      onKey(next: (key: MenuKey) => void) {
        listener = next;
        return () => {
          listener = undefined;
        };
      },
      show(text: string) {
        shown.push(text);
      },
    },
  };
}

describe("runMenu", () => {
  it("shows the list, moves, and resolves with the line Enter was pressed on", async () => {
    const io = terminal();
    const picked = runMenu(io.terminal, "Which provider?", ["Anthropic", "OpenAI", "Google"]);
    expect(io.shown.join("")).toContain("Which provider?");
    expect(io.shown.join("")).toContain(MENU_HINT);
    expect(io.shown.join("")).toContain("  › Anthropic");
    io.press({ name: "down" });
    io.press({ name: "down" });
    expect(io.shown.at(-1)).toContain("  › Google");
    // Redrawn in place: up three lines first.
    expect(io.shown.at(-1)?.startsWith("\u001b[3A")).toBe(true);
    io.press({ name: "return" });
    expect(await picked).toBe(2);
    expect(io.listening()).toBe(false);
  });

  it("resolves with nothing when the person presses Esc", async () => {
    const io = terminal();
    const picked = runMenu(io.terminal, "Which provider?", ["Anthropic", "OpenAI"]);
    io.press({ name: "down" });
    io.press({ name: "escape" });
    expect(await picked).toBeUndefined();
    expect(io.listening()).toBe(false);
  });

  it("starts on the line it is told to, for a question with a usual answer", async () => {
    const io = terminal();
    const picked = runMenu(io.terminal, "Keep this rule?", ["yes", "no"], undefined, 1);
    expect(io.shown.join("")).toContain("  › no");
    io.press({ name: "return" });
    expect(await picked).toBe(1);
  });

  it("scrolls a list longer than the window and says where it is", async () => {
    const io = terminal();
    const repos = Array.from({ length: 30 }, (_, index) => `repo-${index + 1}`);
    const picked = runMenu({ ...io.terminal, rows: 24 }, "Which repo?", repos);
    expect(io.shown.join("")).toContain("1 of 30");
    expect(io.shown.join("")).not.toContain("repo-13");
    for (let press = 0; press < 14; press += 1) {
      io.press({ name: "down" });
    }
    const last = io.shown.at(-1) ?? "";
    expect(last).toContain("  › repo-15");
    expect(last).toContain("15 of 30");
    expect(last).not.toContain("repo-3\r");
    // Twelve lines and the count: the redraw goes up exactly that far.
    expect(last.startsWith("\u001b[13A")).toBe(true);
    io.press({ name: "return" });
    expect(await picked).toBe(14);
  });

  it("cuts a line wider than the window, so the redraw stays in step", async () => {
    const io = terminal();
    void runMenu({ ...io.terminal, columns: 30 }, "Which?", ["x".repeat(80), "short"]);
    // The two lines of the list, which are the part that is redrawn.
    const list = (io.shown.at(-1) ?? "").split("\r\n").filter((line) => line.length > 0);
    expect(list).toHaveLength(2);
    const widest = Math.max(...list.map((line) => line.slice(line.lastIndexOf("\r") + 1).length));
    expect(widest).toBeLessThanOrEqual(29);
  });
});

describe("menuWindow", () => {
  it("keeps the current line on the screen", () => {
    expect(menuWindow(0, 5, 12, 0)).toBe(0);
    expect(menuWindow(12, 30, 12, 0)).toBe(1);
    expect(menuWindow(29, 30, 12, 0)).toBe(18);
    expect(menuWindow(3, 30, 12, 10)).toBe(3);
  });
});
