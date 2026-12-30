import { describe, expect, it } from "vitest";
import { registry } from "./registry";
import { WHAT_IT_TESTS } from "./what-it-tests";

describe("what the site says it tests", () => {
  const items = WHAT_IT_TESTS.flatMap((group) => group.items);

  it("has every rule type of every plugin once, under the plugin that does it", () => {
    const listed = items.map((item) => `${item.plugin} ${item.rule ?? "notes"}`).sort();
    const real = registry.flatMap((entry) => (entry.handles ?? ["notes"]).map((rule) => `${entry.id} ${rule}`)).sort();
    expect(listed).toEqual(real);
  });

  it("only says any app for what can run without Supabase", () => {
    for (const item of items.filter((candidate) => candidate.worksOn === "Any app")) {
      const targets = registry.find((entry) => entry.id === item.plugin)?.permissions?.targets ?? [];
      expect(targets.some((target) => target === "app-http" || target === "app-files"), item.plugin).toBe(true);
    }
  });
});
