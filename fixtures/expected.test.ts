import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const here = dirname(fileURLToPath(import.meta.url));
const variantsDir = resolve(here, "expenses", "variants");

const OUTCOMES = [
  "proven_fail",
  "not_reproduced",
  "advisory",
  "not_tested",
  "not_applicable",
] as const;

interface Fixture {
  name: string;
  expected: { rules: Record<string, string> };
  contract: { rules: { id: string }[] };
}

/** Each seeded flaw, keyed by variant/twin, and the rules it should break. */
const seededFlaws: Record<string, string | string[]> = {
  // The same flaw, found by the isolation probe and by a two-step journey.
  "isolation-broken/flawed": ["expenses-owner-only", "expense-journey-owner-only"],
  "anon-read/flawed": "profiles-private",
  "storage-open/flawed": "receipts-bucket",
  "route-unauth/flawed": "api-requires-login",
  "route-idor/flawed": "expense-route-owner-only",
  "self-promotion/flawed": "no-self-promotion",
};

const fixtureNames = [
  "anon-read/fixed",
  "anon-read/flawed",
  "isolation-broken/fixed",
  "isolation-broken/flawed",
  "route-idor/fixed",
  "route-idor/flawed",
  "route-unauth/fixed",
  "route-unauth/flawed",
  "self-promotion/fixed",
  "self-promotion/flawed",
  "storage-open/fixed",
  "storage-open/flawed",
];

function loadFixtures(): Fixture[] {
  return readdirSync(variantsDir, { withFileTypes: true })
    .filter((variant) => variant.isDirectory())
    .flatMap((variant) =>
      readdirSync(join(variantsDir, variant.name), { withFileTypes: true })
        .filter((twin) => twin.isDirectory())
        .map((twin) => {
          const dir = join(variantsDir, variant.name, twin.name);
          return {
            name: `${variant.name}/${twin.name}`,
            expected: JSON.parse(readFileSync(join(dir, "expected.json"), "utf-8")),
            contract: yaml.load(
              readFileSync(join(dir, "validationroom.yaml"), "utf-8"),
            ) as Fixture["contract"],
          };
        }),
    );
}

const fixtures = loadFixtures();

describe("fixture expected outcomes", () => {
  it("has a flawed and fixed twin for each of the six variants", () => {
    expect(fixtures.map((fixture) => fixture.name).sort()).toEqual(fixtureNames);
  });

  it("uses only the five rule outcomes from SPEC §3.3", () => {
    for (const fixture of fixtures) {
      for (const [rule, outcome] of Object.entries(fixture.expected.rules)) {
        expect(OUTCOMES, `${fixture.name} / ${rule}`).toContain(outcome);
      }
    }
  });

  it("never expects not_tested", () => {
    for (const fixture of fixtures) {
      expect(Object.values(fixture.expected.rules), fixture.name).not.toContain("not_tested");
    }
  });

  it("expects one outcome for every rule in the contract", () => {
    for (const fixture of fixtures) {
      const contractRuleIds = fixture.contract.rules.map((rule) => rule.id).sort();
      expect(Object.keys(fixture.expected.rules).sort(), fixture.name).toEqual(contractRuleIds);
    }
  });

  it("expects receipts-bucket to be not_reproduced everywhere except storage-open/flawed", () => {
    for (const fixture of fixtures) {
      const expected = fixture.name === "storage-open/flawed" ? "proven_fail" : "not_reproduced";
      expect(fixture.expected.rules["receipts-bucket"], fixture.name).toBe(expected);
    }
  });

  it("expects proven_fail only on the seeded flaw, and never on a fixed twin", () => {
    for (const fixture of fixtures) {
      const failing = Object.entries(fixture.expected.rules)
        .filter(([, outcome]) => outcome === "proven_fail")
        .map(([rule]) => rule);
      const flaw = seededFlaws[fixture.name];
      expect(failing.sort(), fixture.name).toEqual(
        flaw === undefined ? [] : (Array.isArray(flaw) ? [...flaw] : [flaw]).sort(),
      );
    }
  });
});
