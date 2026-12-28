import { describe, expect, it } from "vitest";
import type { ProbeContext, Rule } from "@validationroom/core";
import { idAt, ownershipPlugin, withMarker, findId } from "./ownership.js";

const RULE: Rule = {
  id: "notes-are-the-owners",
  type: "ownership",
  create: "POST /api/notes",
  body: { text: "{marker}", tags: ["{marker}"] },
  read: "GET /api/notes/{id}",
  change: "PATCH /api/notes/{id}",
  delete: "DELETE /api/notes/{id}",
};

/** A tiny notes app in memory. `forget` names the step where it forgets to check the owner. */
function context(forget?: "read" | "change" | "delete", options: { noId?: boolean; refuseCreate?: number } = {}): ProbeContext {
  const notes = new Map<string, { owner: string; text: string }>();
  const client = (user: string) => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (name: string) => client(name),
    async request(input: { method?: string; path: string; body?: string }) {
      const answer = (status: number, body: unknown) => ({ status, headers: {}, body: JSON.stringify(body) });
      const method = input.method ?? "GET";
      if (method === "POST" && input.path === "/api/notes") {
        if (options.refuseCreate !== undefined) {
          return answer(options.refuseCreate, { error: "no" });
        }
        const id = String(notes.size + 1);
        notes.set(id, { owner: user, text: input.body ?? "" });
        return answer(201, options.noId === true ? { ok: true } : { id });
      }
      const id = input.path.split("/").pop() ?? "";
      const note = notes.get(id);
      if (note === undefined) {
        return answer(404, { error: "none" });
      }
      const mine = note.owner === user;
      if (method === "GET") {
        return mine || forget === "read" ? answer(200, { id, text: note.text }) : answer(404, {});
      }
      if (method === "PATCH") {
        if (!mine && forget !== "change") {
          return answer(404, {});
        }
        note.text = input.body ?? "";
        return answer(200, {});
      }
      if (!mine && forget !== "delete") {
        return answer(404, {});
      }
      notes.delete(id);
      return answer(200, {});
    },
  });
  return { http: client("anon") } as unknown as ProbeContext;
}

async function outcome(rule: Rule, probe: ProbeContext) {
  const cases = ownershipPlugin.plan(rule, {} as never, []);
  expect(cases).toHaveLength(1);
  const observation = await ownershipPlugin.run(cases[0] as never, probe);
  return { observation, judgement: ownershipPlugin.judge(rule, [observation]) };
}

describe("the ownership rule", () => {
  it("holds when the other user can't read, change or delete the record", async () => {
    const { observation, judgement } = await outcome(RULE, context());
    expect(observation.markers).toEqual([]);
    expect(judgement.outcome).toBe("not_reproduced");
    expect(judgement.detail).toContain("tried to read, change and delete it and couldn't");
  });

  it.each(["read", "change", "delete"] as const)("fails when the other user can %s it", async (step) => {
    const { observation, judgement } = await outcome(RULE, context(step));
    expect(observation.markers).toEqual([step]);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("user_b, a different signed-in user");
    // Nothing the app answered is kept.
    expect(observation.body).toBeUndefined();
    expect(JSON.stringify(observation)).not.toContain("vr-own-");
  });

  it("is not tested when the owner can't make a record, or its id isn't in the answer", async () => {
    const refused = await outcome(RULE, context(undefined, { refuseCreate: 401 }));
    expect(refused.judgement.outcome).toBe("not_tested");
    expect(refused.judgement.reason).toContain("answered user_a with HTTP 401");
    expect(refused.judgement.reason).toContain("didn't take the test user's session");

    const noId = await outcome(RULE, context(undefined, { noId: true }));
    expect(noId.judgement.outcome).toBe("not_tested");
    expect(noId.judgement.reason).toContain("has no id that could be found");
  });

  it("is not tested when the rule is written wrongly, and says how to write it", async () => {
    const noMarker = await outcome({ ...RULE, body: { text: "hello" } } as Rule, context());
    expect(noMarker.judgement.outcome).toBe("not_tested");
    expect(noMarker.judgement.reason).toContain('no "{marker}" in it');

    const noPlace = await outcome({ ...RULE, read: "GET /api/notes" } as Rule, context());
    expect(noPlace.judgement.reason).toContain("has no {id} in it");
  });

  it("only tries the steps the rule names", async () => {
    const readOnly: Rule = {
      id: "r",
      type: "ownership",
      create: "POST /api/notes",
      body: { text: "{marker}" },
      read: "GET /api/notes/{id}",
    };
    // The app forgets the owner on delete, but the rule has no delete step.
    const { judgement } = await outcome(readOnly, context("delete"));
    expect(judgement.outcome).toBe("not_reproduced");
    expect(judgement.detail).toContain("tried to read it and couldn't");
  });
});

describe("helpers", () => {
  it("puts the marker in at any depth, and reads an id at a dotted path", () => {
    expect(withMarker({ a: "x {marker}", b: [{ c: "{marker}" }], n: 1 }, "M")).toEqual({ a: "x M", b: [{ c: "M" }], n: 1 });
    expect(idAt({ data: { id: 7 } }, "data.id")).toBe("7");
    expect(idAt({ id: "abc" }, "id")).toBe("abc");
    expect(idAt({ id: {} }, "id")).toBeUndefined();
    expect(idAt("text", "id")).toBeUndefined();
  });
});

describe("findId", () => {
  it("looks at the top, then in the part that holds the marker, and never guesses between two", () => {
    expect(findId({ id: 7 }, "m")).toBe("7");
    expect(findId({ _id: "x" }, "m")).toBe("x");
    expect(findId({ data: { id: "d1" } }, "m")).toBe("d1");
    expect(findId({ data: [{ id: "d2", text: "m" }] }, "m")).toBe("d2");
    expect(findId({ user: { id: "u" }, note: { id: "n", text: "m" } }, "m")).toBe("n");
    expect(findId({ user: { id: "u" }, note: { id: "n" } }, "m")).toBeUndefined();
    expect(findId("text", "m")).toBeUndefined();
  });
});
