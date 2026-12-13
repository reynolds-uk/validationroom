import { describe, expect, it } from "vitest";
import type { AppModel, ProbeContext, Rule } from "@validationroom/core";
import { badSignatureHeaders, webhookSignaturePlugin } from "./webhook.js";

const MODEL = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

const RULE: Rule = {
  id: "webhooks-check-signatures",
  type: "webhook_signature",
  routes: ["POST /api/webhooks/stripe"],
};

interface Sent {
  persona: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

/** An app that answers unsigned and signed-looking requests with the given statuses. */
function context(unsigned: number | Error, signed: number | Error) {
  const sent: Sent[] = [];
  const http = (persona: string): ProbeContext["http"] => ({
    baseUrl: "http://127.0.0.1:3000/",
    as: (next) => http(next),
    request: async (input) => {
      const headers = (input.headers ?? {}) as Record<string, string>;
      sent.push({
        persona,
        method: input.method ?? "GET",
        path: input.path,
        headers,
        body: String(input.body ?? ""),
      });
      const answer = "stripe-signature" in headers ? signed : unsigned;
      if (answer instanceof Error) {
        throw answer;
      }
      return { status: answer, headers: {}, body: JSON.stringify({ received: answer < 300 }) };
    },
  });
  return { ctx: { personas: {}, anon: {}, http: http("anon") } as unknown as ProbeContext, sent };
}

async function check(unsigned: number | Error, signed: number | Error, rule: Rule = RULE) {
  const { ctx, sent } = context(unsigned, signed);
  const observations = [];
  for (const probeCase of webhookSignaturePlugin.plan(rule, MODEL, [])) {
    try {
      observations.push(await webhookSignaturePlugin.run(probeCase, ctx));
    } catch (error) {
      observations.push({
        case: probeCase.id,
        persona: "anon",
        operation: "POST",
        request: probeCase.description,
        status: null,
        error: (error as Error).message,
      } as never);
    }
  }
  return { judgement: webhookSignaturePlugin.judge(rule, observations), sent };
}

describe("webhook signature", () => {
  it("sends one unsigned and one wrongly signed made-up event, as an anonymous caller", async () => {
    const { sent } = await check(400, 400);
    expect(sent).toHaveLength(2);
    expect(sent.every((request) => request.persona === "anon" && request.method === "POST")).toBe(
      true,
    );
    expect(sent[0]?.headers["stripe-signature"]).toBeUndefined();
    expect(sent[1]?.headers["stripe-signature"]).toMatch(/^t=\d+,v1=0{64}$/);
    expect(JSON.parse(sent[0]?.body ?? "{}").data.object.id).toMatch(/^VR-webhook-/);
  });

  it("fails when either request is accepted", async () => {
    const unsigned = await check(200, 400);
    expect(unsigned.judgement.outcome).toBe("proven_fail");
    expect(unsigned.judgement.detail).toContain("with no signature was accepted (HTTP 200)");
    const wrong = await check(401, 204);
    expect(wrong.judgement.outcome).toBe("proven_fail");
    expect(wrong.judgement.detail).toContain("with a signature that can't verify was accepted");
  });

  it("holds when both are refused", async () => {
    const { judgement } = await check(400, 401);
    expect(judgement).toEqual({
      outcome: "not_reproduced",
      detail: "Requests with no signature and with a wrong one were refused (HTTP 400, 401).",
    });
  });

  it("can't tell when the route is missing, the app fails or nothing answers", async () => {
    expect((await check(404, 404)).judgement.reason).toContain("isn't served at that method");
    expect((await check(500, 400)).judgement.reason).toContain("the app failed");
    expect((await check(new Error("connection refused"), 400)).judgement.outcome).toBe(
      "not_tested",
    );
  });

  it("puts a value in a dynamic segment and reports a badly written route", async () => {
    const dynamic: Rule = { ...RULE, routes: ["POST /api/hooks/*"] } as Rule;
    const { sent } = await check(400, 400, dynamic);
    expect(sent[0]?.path).toBe("/api/hooks/validationroom");
    const bad: Rule = { ...RULE, routes: ["/api/webhooks"] } as Rule;
    const { judgement } = await check(400, 400, bad);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain('is not written as "METHOD /path"');
  });

  it("only plans and judges webhook_signature rules", () => {
    const other: Rule = { id: "x", type: "client_secrets" };
    expect(webhookSignaturePlugin.plan(other, MODEL, [])).toEqual([]);
    expect(webhookSignaturePlugin.judge(other, []).outcome).toBe("not_tested");
    expect(webhookSignaturePlugin.judge(RULE, []).outcome).toBe("not_tested");
  });

  it("uses each common provider's header shape", () => {
    expect(Object.keys(badSignatureHeaders(1_700_000_000_000))).toEqual(
      expect.arrayContaining(["stripe-signature", "x-hub-signature-256", "svix-signature", "webhook-signature"]),
    );
  });
});
