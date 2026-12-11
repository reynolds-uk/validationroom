import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendCost, estimateCost, readCostLog, withCostLog } from "./cost.js";
import type { ModelClient } from "./model.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-cost-"));
  dirs.push(dir);
  return join(dir, "cost.json");
}

describe("estimateCost", () => {
  it("prices input and output tokens separately", () => {
    const cost = estimateCost("anthropic", { inputTokens: 1_000_000, outputTokens: 1_000_000 });
    expect(cost).toBeCloseTo(1.5, 5);
  });

  it("returns zero for no tokens", () => {
    expect(estimateCost("openai", { inputTokens: 0, outputTokens: 0 })).toBe(0);
  });
});

describe("cost log", () => {
  it("appends entries and keeps a running total", () => {
    const path = tempFile();
    appendCost(path, {
      at: "2026-12-11T00:00:00.000Z",
      role: "rules",
      vendor: "anthropic",
      model: "cheap",
      input_tokens: 10,
      output_tokens: 5,
      cost_usd: 0.1,
    });
    const log = appendCost(path, {
      at: "2026-12-11T00:01:00.000Z",
      role: "explain",
      vendor: "openai",
      model: "cheap",
      input_tokens: 20,
      output_tokens: 10,
      cost_usd: 0.2,
    });

    expect(log.entries).toHaveLength(2);
    expect(log.total_usd).toBeCloseTo(0.3, 5);
    expect(readCostLog(path).entries).toHaveLength(2);
  });

  it("starts from an empty log when the file is missing", () => {
    expect(readCostLog(join(tempFile(), "missing.json"))).toEqual({ entries: [], total_usd: 0 });
  });

  it("records the cost of every call through the wrapper", async () => {
    const path = tempFile();
    const client: ModelClient = {
      spec: { vendor: "google", model: "cheap" },
      generate: async () => ({ text: "ok", usage: { inputTokens: 1, outputTokens: 1 } }),
    };

    const wrapped = withCostLog(client, path, () => new Date("2026-12-11T00:00:00.000Z"));
    await wrapped.generate({ role: "explain", system: "s", prompt: "p" });

    const log = readCostLog(path);
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toMatchObject({ role: "explain", vendor: "google", model: "cheap" });
  });
});
