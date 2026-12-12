import { describe, expect, it } from "vitest";
import { askIntent, intentFrom, intentFromArgs, splitNever } from "./intent.js";

describe("owner intent", () => {
  it("reads the flags, with --never repeated", () => {
    expect(
      intentFromArgs([
        "init",
        "--purpose",
        "Book  physio appointments",
        "--never",
        "a slot is booked twice",
        "--never",
        "a patient sees another's notes; staff delete bookings",
      ]),
    ).toEqual({
      purpose: "Book physio appointments",
      never: [
        "a slot is booked twice",
        "a patient sees another's notes",
        "staff delete bookings",
      ],
    });
  });

  it("is undefined when nothing was said", () => {
    expect(intentFromArgs(["init", "--no-ai"])).toBeUndefined();
    expect(intentFrom({ purpose: "  ", users: "", never: [" ; "] })).toBeUndefined();
  });

  it("ignores a flag with no value", () => {
    expect(intentFromArgs(["init", "--purpose", "--no-ai"])).toBeUndefined();
  });

  it("caps the length and number of answers", () => {
    expect(splitNever(Array.from({ length: 30 }, (_, i) => `rule ${i}`).join(";"))).toHaveLength(
      20,
    );
    expect(intentFrom({ purpose: "x".repeat(900) })?.purpose).toHaveLength(500);
  });

  it("asks the three questions in order and skips blank answers", async () => {
    const asked: string[] = [];
    const answers = ["Shared shopping lists", "", "one family sees another's list"];
    const intent = await askIntent(async (question) => {
      asked.push(question);
      return answers.shift() ?? "";
    });
    expect(asked).toHaveLength(3);
    expect(asked[2]).toContain("What must never happen?");
    expect(intent).toEqual({
      purpose: "Shared shopping lists",
      never: ["one family sees another's list"],
    });
  });
});
