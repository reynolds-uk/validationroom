import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { REAL_APPS, SAMPLE_APPS } from "./accuracy";

const variantsDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/expenses/variants",
);

function expected(variant: string, twin: "flawed" | "fixed"): Record<string, string> {
  return (
    JSON.parse(readFileSync(join(variantsDir, variant, twin, "expected.json"), "utf-8")) as {
      rules: Record<string, string>;
    }
  ).rules;
}

describe("/accuracy matches what the fixture gate proves", () => {
  it("lists every sample app", () => {
    const onDisk = readdirSync(variantsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(SAMPLE_APPS.map((app) => app.variant).sort()).toEqual(onDisk);
  });

  it("names the rules that fail on each flawed copy, and all hold on the fixed copy", () => {
    for (const app of SAMPLE_APPS) {
      const flawed = expected(app.variant, "flawed");
      const fixed = expected(app.variant, "fixed");
      const failing = Object.entries(flawed)
        .filter(([, outcome]) => outcome === "proven_fail")
        .map(([rule]) => rule)
        .sort();
      expect(failing, app.variant).toEqual([...app.caughtBy].sort());
      expect(Object.keys(flawed), app.variant).toHaveLength(app.rules);
      expect(new Set(Object.values(fixed)), app.variant).toEqual(new Set(["not_reproduced"]));
    }
  });

  it("gives the same totals in the README", () => {
    const readme = readFileSync(join(variantsDir, "../../../README.md"), "utf-8");
    const { tried, ranEndToEnd, rules, held, failed, notTested } = REAL_APPS;
    expect(readme).toContain(`[${tried} public apps]`);
    expect(readme).toContain(`| ${ranEndToEnd} of ${tried} | ${rules} | ${held} | ${failed} | ${notTested} |`);
  });

  it("adds up", () => {
    expect(REAL_APPS.ranEndToEnd + REAL_APPS.testUsersRefused).toBe(REAL_APPS.tried);
    expect(REAL_APPS.builtWithLovable).toBeLessThanOrEqual(REAL_APPS.tried);
    expect(REAL_APPS.noUserTable).toBeLessThanOrEqual(REAL_APPS.ranEndToEnd);
    expect(REAL_APPS.secretKeys).toBeLessThanOrEqual(REAL_APPS.failed);
    expect(REAL_APPS.mayDiffer).toBeLessThanOrEqual(REAL_APPS.ranEndToEnd);
    expect(REAL_APPS.held + REAL_APPS.failed + REAL_APPS.notTested).toBe(REAL_APPS.rules);
  });
});
