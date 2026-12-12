import { describe, expect, it } from "vitest";
import { isDuplicateLogEntry } from "./sigstore.js";

describe("isDuplicateLogEntry", () => {
  it("recognises the transparency log's duplicate answer, and nothing else", () => {
    expect(
      isDuplicateLogEntry(
        new Error(
          "error creating tlog entry - (409) an equivalent entry already exists in the transparency log with UUID abc",
        ),
      ),
    ).toBe(true);
    expect(isDuplicateLogEntry(new Error("error creating tlog entry - (500) internal error"))).toBe(
      false,
    );
    expect(isDuplicateLogEntry("network down")).toBe(false);
  });
});
