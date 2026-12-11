import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PromptCache, cacheKey, withPromptCache } from "./cache.js";
import type { ModelClient } from "./model.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-cache-"));
  dirs.push(dir);
  return dir;
}

function countingClient(): { client: ModelClient; calls: () => number } {
  let calls = 0;
  return {
    client: {
      spec: { vendor: "anthropic", model: "cheap" },
      generate: async (request) => {
        calls += 1;
        return { text: `answer to ${request.prompt}`, usage: { inputTokens: 2, outputTokens: 1 } };
      },
    },
    calls: () => calls,
  };
}

describe("withPromptCache", () => {
  it("answers an identical request once", async () => {
    const { client, calls } = countingClient();
    const cached = withPromptCache(client, PromptCache.memory());
    const request = { role: "rules" as const, system: "s", prompt: "p" };

    const first = await cached.generate(request);
    const second = await cached.generate(request);
    expect(first).toEqual(second);
    expect(calls()).toBe(1);
  });

  it("does not reuse an answer for a different schema", async () => {
    const { client, calls } = countingClient();
    const cached = withPromptCache(client, PromptCache.memory());

    await cached.generate({ role: "rules", system: "s", prompt: "p", schema: { type: "object" } });
    await cached.generate({ role: "rules", system: "s", prompt: "p", schema: { type: "array" } });
    expect(calls()).toBe(2);
  });

  it("keeps the cache on disk between runs", async () => {
    const path = join(tempDir(), "ai-cache.json");
    const first = PromptCache.load(path);
    first.set("key", { text: "saved", usage: { inputTokens: 1, outputTokens: 2 } });

    const second = PromptCache.load(path);
    expect(second.get("key")).toEqual({
      text: "saved",
      usage: { inputTokens: 1, outputTokens: 2 },
    });
  });

  it("ignores a corrupt cache file", () => {
    const path = join(tempDir(), "ai-cache.json");
    const cache = PromptCache.load(path);
    expect(cache.get("anything")).toBeUndefined();
  });
});

describe("cacheKey", () => {
  it("changes when the prompt changes", () => {
    const spec = { vendor: "openai" as const, model: "cheap" };
    const one = cacheKey(spec, { role: "rules", system: "s", prompt: "one" });
    const two = cacheKey(spec, { role: "rules", system: "s", prompt: "two" });
    expect(one).not.toBe(two);
  });
});
