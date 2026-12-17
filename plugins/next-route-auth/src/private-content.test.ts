import { describe, expect, it } from "vitest";
import type { AppModel, ProbeContext, ProbeObservation, Rule } from "@validationroom/core";
import { privateContentPlugin } from "./private-content.js";

const MODEL = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

const RULE: Rule = {
  id: "no-notes-before-sign-in",
  type: "private_content",
  routes: ["GET /dashboard"],
  must_not_contain: ["Ada's private note", "marker:notes"],
};

function context(answer: { status: number; body: string } | Error, seeded: unknown[] = []) {
  const sent: { persona: string; method: string; path: string }[] = [];
  const http = (persona: string): ProbeContext["http"] => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (next) => http(next),
    request: async (input) => {
      sent.push({ persona, method: input.method ?? "GET", path: input.path });
      if (answer instanceof Error) {
        throw answer;
      }
      return { status: answer.status, headers: {}, body: answer.body };
    },
  });
  return {
    ctx: { personas: {}, anon: {}, http: http("anon"), seeded } as unknown as ProbeContext,
    sent,
  };
}

async function check(answer: { status: number; body: string } | Error, seeded: unknown[] = []) {
  const { ctx, sent } = context(answer, seeded);
  const observations: ProbeObservation[] = [];
  for (const probeCase of privateContentPlugin.plan(RULE, MODEL, [])) {
    try {
      observations.push(await privateContentPlugin.run(probeCase, ctx));
    } catch (error) {
      observations.push({
        case: probeCase.id,
        persona: "anon",
        operation: "GET",
        request: probeCase.description,
        status: null,
        fingerprint: { type: "empty" },
        markers: [],
        count: 0,
        error: (error as Error).message,
      });
    }
  }
  return { judgement: privateContentPlugin.judge(RULE, observations), observations, sent };
}

const SEEDED = [{ table: "notes", column: "body", value: "VR-run1-note" }];

describe("the private_content plugin", () => {
  it("plans one case per route, as the anonymous caller", () => {
    const cases = privateContentPlugin.plan(RULE, MODEL, []);
    expect(cases).toHaveLength(1);
    expect(cases[0]?.persona).toBe("anon");
  });

  it("is a failure when the page shows listed text to a visitor", async () => {
    const { judgement, sent } = await check(
      { status: 200, body: "<h1>Notes</h1><p>Ada's private note</p>" },
      SEEDED,
    );
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("must_not_contain[0]");
    expect(judgement.detail).not.toContain("Ada");
    expect(sent[0]).toEqual({ persona: "anon", method: "GET", path: "/dashboard" });
  });

  it("finds the made-up marker the seed wrote when the rule says marker:<table>", async () => {
    const { judgement } = await check({ status: 200, body: "VR-run1-note" }, SEEDED);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("must_not_contain[1]");
  });

  it("holds when the page loaded and none of the text is in it", async () => {
    const { judgement } = await check({ status: 200, body: "<h1>Sign in</h1>" }, SEEDED);
    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("holds when the visitor is sent to sign in", async () => {
    const { judgement } = await check({ status: 302, body: "" }, SEEDED);
    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("holds when the visitor is refused", async () => {
    const { judgement } = await check({ status: 401, body: "{}" }, SEEDED);
    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("cannot be told on a 404, a 500 or no answer", async () => {
    for (const answer of [
      { status: 404, body: "" },
      { status: 500, body: "" },
      new Error("fetch failed"),
    ]) {
      const { judgement } = await check(answer, SEEDED);
      expect(judgement.outcome).toBe("not_tested");
    }
  });

  it("cannot look for a marker when no rows were written, and says to list the text", async () => {
    const { judgement } = await check({ status: 200, body: "nothing" }, []);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("list the text itself");
  });

  it("never keeps the page", async () => {
    const { observations } = await check({ status: 200, body: "Ada's private note" }, SEEDED);
    expect(observations[0]?.body).toBeUndefined();
    expect(JSON.stringify(observations)).not.toContain("Ada");
  });
});
