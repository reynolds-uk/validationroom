import { describe, expect, it } from "vitest";
import { fingerprintOf, makeObservation, markersIn } from "./observation.js";
import { redactBody, toEvidence } from "./redact.js";
import type { ProbeCase } from "./types.js";

const CASE: ProbeCase = {
  id: "isolation:select:vr_a->vr_b",
  rule: "expenses-owner-only",
  persona: "vr_a",
  description: "vr_a reads vr_b's row",
};

describe("markersIn", () => {
  it("finds markers in nested values without duplicates", () => {
    const body = {
      rows: [
        { description: "VR-run42-A lunch", note: "VR-run42-A" },
        { description: "VR-run42-B dinner" },
      ],
      meta: { text: "prefix VR-run42-A suffix" },
    };

    expect(markersIn(body)).toEqual(["VR-run42-A", "VR-run42-B"]);
  });

  it("ignores strings that merely contain the letters", () => {
    expect(markersIn({ note: "AVR-x VRx VR-" })).toEqual([]);
  });
});

describe("fingerprintOf", () => {
  it("describes the shape of an array without its values", () => {
    const fingerprint = fingerprintOf([
      { id: "1", amount: 4, description: "secret" },
      { id: "2", user_id: "b" },
    ]);

    expect(fingerprint).toEqual({
      type: "array",
      items: 2,
      fields: ["amount", "description", "id", "user_id"],
    });
    expect(JSON.stringify(fingerprint)).not.toContain("secret");
  });

  it("describes an object and an empty body", () => {
    expect(fingerprintOf({ message: "no" })).toEqual({ type: "object", fields: ["message"] });
    expect(fingerprintOf(null)).toEqual({ type: "empty" });
    expect(fingerprintOf("text")).toEqual({ type: "text" });
  });
});

describe("redactBody", () => {
  it("keeps markers and hashes every other string", () => {
    const redacted = redactBody({
      marker: "VR-run42-B",
      email: "person@example.test",
      list: ["VR-run42-B", "another value"],
      count: 3,
      enabled: true,
      missing: null,
    });

    expect(redacted).toEqual({
      marker: "VR-run42-B",
      email: "sha256:143b53b0840f6e1f",
      list: ["VR-run42-B", "sha256:c9bb76c01ce8e3ad"],
      count: 3,
      enabled: true,
      missing: null,
    });
  });

  it("does not keep a seed marker embedded in free text", () => {
    const redacted = redactBody("row VR-run42-B was read");
    expect(typeof redacted).toBe("string");
    expect(redacted).toMatch(/^sha256:/);
  });
});

describe("toEvidence", () => {
  it("carries facts and a redacted body, never the raw values", () => {
    const observation = makeObservation({
      probeCase: CASE,
      operation: "select",
      request: "GET /rest/v1/expenses?user_id=eq.<target>",
      status: 200,
      body: [
        {
          id: "9b2a",
          user_id: "user-b",
          description: "VR-run42-B",
          receipt_url: "https://example.test/private/receipt.pdf",
        },
      ],
    });

    const evidence = toEvidence(
      "ev_1",
      "vr/supabase-isolation",
      "expenses-owner-only",
      observation,
    );
    const serialised = JSON.stringify(evidence);

    expect(evidence.id).toBe("ev_1");
    expect(evidence.markers).toEqual(["VR-run42-B"]);
    expect(evidence.count).toBe(1);
    expect(evidence.fingerprint.fields).toContain("receipt_url");
    expect(serialised).toContain("VR-run42-B");
    expect(serialised).not.toContain("user-b");
    expect(serialised).not.toContain("example.test/private");
    expect(serialised).not.toContain("receipt.pdf");
  });
});
