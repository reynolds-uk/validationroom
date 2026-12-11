import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import Ajv from "ajv";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

import { sampleReceipt, sampleRuleText } from "./sample-receipt";

const root = resolve(__dirname, "../../..");
const schema = JSON.parse(readFileSync(resolve(root, "spec", "receipt.schema.json"), "utf-8"));

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile<typeof sampleReceipt>(schema);

describe("sample receipt", () => {
  it("validates against spec/receipt.schema.json", () => {
    const valid = validate(sampleReceipt);
    expect(validate.errors ?? []).toEqual([]);
    expect(valid).toBe(true);
  });

  it("rejects a receipt with an outcome outside the five states", () => {
    const broken = {
      ...sampleReceipt,
      results: [{ rule: "expenses-owner-only", outcome: "passed" }],
    };
    expect(validate(broken)).toBe(false);
  });

  it("keeps the summary counts in step with the results", () => {
    const counts = {
      proven_fail: 0,
      not_reproduced: 0,
      advisory: 0,
      not_tested: 0,
      not_applicable: 0,
    };
    for (const result of sampleReceipt.results) {
      counts[result.outcome] += 1;
    }
    expect(sampleReceipt.summary).toEqual(counts);
  });

  it("has a plain-English label for every rule", () => {
    for (const result of sampleReceipt.results) {
      expect(sampleRuleText[result.rule]).toBeTruthy();
    }
  });
});
