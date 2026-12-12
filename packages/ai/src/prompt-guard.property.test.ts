import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findSecrets } from "./prompt-guard.js";

// Wherever a key lands in a prompt, and whatever surrounds it, it is found.
const join = (...parts: string[]): string => parts.join("");
const token = fc.stringMatching(/^[A-Za-z0-9]{24,40}$/);

describe("prompt guard, on generated prompts", () => {
  it("finds a key anywhere in a prompt", () => {
    fc.assert(
      fc.property(
        fc.json(),
        fc.json(),
        token,
        fc.constantFrom(
          (t: string) => join("sb_", "secret_", t),
          (t: string) => join("sk-", "ant-", t),
          (t: string) => join("gh", "p_", t),
          (t: string) => join("AI", "za", t, "0123456789"),
          (t: string) => join("postgresql://postgres:", t, "@db.example.co:5432/db"),
        ),
        (before, after, t, make) => {
          expect(findSecrets(`${before}\n${make(t)}\n${after}`).length).toBeGreaterThan(0);
        },
      ),
    );
  });
});
