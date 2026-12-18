import { describe, expect, it } from "vitest";
import { checkKey, looksLikeKey } from "./credentials.js";

const answers = (status: number, body = "{}"): typeof fetch =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("looksLikeKey", () => {
  it("turns away what is plainly not a key", () => {
    expect(looksLikeKey("4")).toBe(false);
    expect(looksLikeKey("i don't have one of these yet")).toBe(false);
    expect(looksLikeKey("sk-or-v1-0123456789abcdef")).toBe(true);
  });
});

describe("checkKey", () => {
  it("says ok when the provider accepts the key", async () => {
    expect(await checkKey("anthropic", "k".repeat(30), answers(200))).toBe("ok");
  });

  it("says refused only when the provider says so plainly", async () => {
    expect(await checkKey("openrouter", "k".repeat(30), answers(401))).toBe("refused");
    expect(await checkKey("openai", "k".repeat(30), answers(403))).toBe("refused");
    expect(
      await checkKey("google", "k".repeat(30), answers(400, '{"error":{"message":"API key not valid."}}')),
    ).toBe("refused");
  });

  it("says unknown for anything else, so a working key is never turned away", async () => {
    expect(await checkKey("anthropic", "k".repeat(30), answers(500))).toBe("unknown");
    expect(await checkKey("google", "k".repeat(30), answers(400, "bad request"))).toBe("unknown");
    expect(await checkKey("openai", "k".repeat(30), answers(429))).toBe("unknown");
    const offline = (async () => {
      throw new Error("no network");
    }) as unknown as typeof fetch;
    expect(await checkKey("anthropic", "k".repeat(30), offline)).toBe("unknown");
  });

  it("doesn't ask providers it has no request for", async () => {
    let asked = false;
    const spy = (async () => {
      asked = true;
      return new Response("{}", { status: 401 });
    }) as unknown as typeof fetch;
    expect(await checkKey("opencode", "k".repeat(30), spy)).toBe("unknown");
    expect(await checkKey("gateway", "k".repeat(30), spy)).toBe("unknown");
    expect(asked).toBe(false);
  });

  it("sends the key in a header, never in the address", async () => {
    const seen: string[] = [];
    const spy = (async (url: string) => {
      seen.push(url);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    for (const id of ["anthropic", "openai", "google", "openrouter"] as const) {
      await checkKey(id, "secret-key-value-0123456789", spy);
    }
    expect(seen).toHaveLength(4);
    expect(seen.join(" ")).not.toContain("secret-key-value");
  });
});

describe("refusedProviders", () => {
  it("names the providers that refuse their key, and asks only those with one", async () => {
    const asked: string[] = [];
    const spy = (async (url: string) => {
      asked.push(url);
      return new Response("{}", { status: new URL(url).hostname === "api.anthropic.com" ? 401 : 200 });
    }) as unknown as typeof fetch;
    const { refusedProviders } = await import("./credentials.js");
    const refused = await refusedProviders(
      { ANTHROPIC_API_KEY: "k".repeat(30), OPENROUTER_API_KEY: "k".repeat(30), OPENAI_API_KEY: " " },
      spy,
    );
    expect(refused.map((provider) => provider.name)).toEqual(["Anthropic"]);
    expect(asked).toHaveLength(2);
  });
});
