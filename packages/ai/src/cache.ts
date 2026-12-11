import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ModelClient, ModelRequest, ModelResponse, ModelSpec } from "./model.js";
import { isRecord, sha256Hex, stableJson } from "./util.js";

export interface CacheEntry {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
}

export type CacheEntries = Record<string, CacheEntry>;

/** The key covers everything that can change an answer, including the schema. */
export function cacheKey(spec: ModelSpec, request: ModelRequest): string {
  return sha256Hex(
    stableJson({
      vendor: spec.vendor,
      model: spec.model,
      role: request.role,
      system: request.system,
      prompt: request.prompt,
      schema: request.schema ?? null,
    }),
  );
}

function readEntries(path: string): CacheEntries {
  let source: string;
  try {
    source = readFileSync(path, "utf-8");
  } catch {
    return {};
  }

  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return {};
  }

  const entries: CacheEntries = {};
  if (!isRecord(value)) {
    return entries;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (
      isRecord(entry) &&
      typeof entry["text"] === "string" &&
      isRecord(entry["usage"]) &&
      typeof entry["usage"]["inputTokens"] === "number" &&
      typeof entry["usage"]["outputTokens"] === "number"
    ) {
      entries[key] = {
        text: entry["text"],
        usage: {
          inputTokens: entry["usage"]["inputTokens"],
          outputTokens: entry["usage"]["outputTokens"],
        },
      };
    }
  }
  return entries;
}

/**
 * A file-backed prompt cache. It makes a repeated run with the same app model
 * and rules cost nothing, which is what "cached re-verify" means in the spec.
 */
export class PromptCache {
  private readonly entries: CacheEntries;

  constructor(
    private readonly path: string | undefined,
    entries: CacheEntries = {},
  ) {
    this.entries = entries;
  }

  static load(path: string): PromptCache {
    return new PromptCache(path, readEntries(path));
  }

  static memory(): PromptCache {
    return new PromptCache(undefined);
  }

  get(key: string): ModelResponse | undefined {
    const entry = this.entries[key];
    return entry === undefined ? undefined : { text: entry.text, usage: { ...entry.usage } };
  }

  set(key: string, response: ModelResponse): void {
    this.entries[key] = { text: response.text, usage: { ...response.usage } };
    this.save();
  }

  save(): void {
    if (this.path === undefined) {
      return;
    }
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(this.entries, null, 2)}\n`, "utf-8");
  }
}

/** Wraps a client so identical requests are answered from the cache. */
export function withPromptCache(client: ModelClient, cache: PromptCache): ModelClient {
  return {
    spec: client.spec,
    async generate(request: ModelRequest): Promise<ModelResponse> {
      const key = cacheKey(client.spec, request);
      const hit = cache.get(key);
      if (hit !== undefined) {
        return hit;
      }
      const response = await client.generate(request);
      cache.set(key, response);
      return response;
    },
  };
}
