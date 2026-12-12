import { describe, expect, it } from "vitest";
import { makeStyle, useColour } from "./style.js";

describe("useColour", () => {
  it("turns colour off for NO_COLOR and CI, on for FORCE_COLOR, and otherwise follows the terminal", () => {
    expect(useColour({ NO_COLOR: "1" }, true)).toBe(false);
    expect(useColour({ CI: "true", FORCE_COLOR: "1" }, true)).toBe(false);
    expect(useColour({ FORCE_COLOR: "1" }, false)).toBe(true);
    expect(useColour({}, true)).toBe(true);
    expect(useColour({}, false)).toBe(false);
  });

  it("leaves text alone when colour is off", () => {
    const plain = makeStyle(false);
    expect(plain.red("x")).toBe("x");
    expect(makeStyle(true).red("x")).not.toBe("x");
  });
});
