import { describe, expect, it } from "vitest";
import { noAnswer } from "./no-answer.js";

describe("noAnswer", () => {
  it("says the app wasn't running when nothing answered", () => {
    expect(noAnswer({ request: "POST /api/expenses", error: "fetch failed" })).toContain(
      "the app wasn't running",
    );
    expect(noAnswer({ request: "POST /api/expenses" })).toContain("npm run dev");
  });

  it("passes any other error on with the request", () => {
    expect(noAnswer({ request: "GET /api/x", error: "redirect loop" })).toBe("GET /api/x: redirect loop");
  });
});
