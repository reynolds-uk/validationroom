import { describe, expect, it } from "vitest";
import { allowedValuesFromCheck } from "./postgres.js";

describe("allowedValuesFromCheck", () => {
  it("reads a text IN list", () => {
    expect(
      allowedValuesFromCheck("CHECK ((submitter_kind = ANY (ARRAY['company'::text, 'reader'::text])))"),
    ).toEqual(["company", "reader"]);
  });

  it("reads a varchar IN list and unescapes quotes", () => {
    expect(
      allowedValuesFromCheck(
        "CHECK (((kind)::text = ANY ((ARRAY['a'::character varying, 'b''s'::character varying])::text[])))",
      ),
    ).toEqual(["a", "b's"]);
  });

  it("ignores other checks", () => {
    expect(allowedValuesFromCheck("CHECK ((length(claim) <= 500))")).toBeUndefined();
    expect(
      allowedValuesFromCheck("CHECK ((x = ANY (ARRAY['a'::text])) OR (x IS NULL))"),
    ).toBeUndefined();
  });
});
