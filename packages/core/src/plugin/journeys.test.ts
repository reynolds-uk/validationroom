import { describe, expect, it } from "vitest";
import type { AppModel } from "../types/app-model.js";
import type { JourneyRule, Rule } from "../types/contract.js";
import type { ProbeContext, RestOptions } from "../context.js";
import { conditionMet, journeyPlugin } from "./journeys.js";

const MODEL = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

// A slot that can be booked twice: the flaw a journey exists to catch.
const DOUBLE_BOOKING: JourneyRule = {
  id: "no-double-booking",
  type: "journey",
  plain: "A slot can't be booked twice.",
  table: "public.slots",
  steps: [
    {
      as: "vr_a",
      request: "POST supabase:/rest/v1/bookings",
      body: { slot_id: "{vr_a.id}", user_id: "{vr_a.user}", note: "{marker}" },
      expect: { status: "2xx" },
      save: { booking: "id" },
    },
    {
      as: "vr_b",
      request: "POST supabase:/rest/v1/bookings",
      body: { slot_id: "{vr_a.id}", user_id: "{vr_b.user}" },
      fail_if: { status: "2xx" },
    },
  ],
};

type Reply = { status: number; body: unknown };

/** A fake app: each test user's REST calls get the next scripted reply. */
function context(replies: Reply[]) {
  const calls: { persona: string; table: string; options: RestOptions }[] = [];
  const client = (persona: string, userId: string) => ({
    name: persona,
    userId,
    rest: async (table: string, options: RestOptions = {}) => {
      calls.push({ persona, table, options });
      return replies.shift() ?? { status: 500, body: null };
    },
  });
  const ctx = {
    personas: { vr_a: client("vr_a", "user-a"), vr_b: client("vr_b", "user-b") },
    anon: client("anon", ""),
    http: {},
    seeded: [{ table: "public.slots", column: "id", value: "slot-1", persona: "vr_a" }],
  } as unknown as ProbeContext;
  return { ctx, calls };
}

async function run(rule: Rule, replies: Reply[]) {
  const { ctx, calls } = context(replies);
  const cases = journeyPlugin.plan(rule, MODEL, []);
  const observations = [];
  for (const probeCase of cases) {
    observations.push(await journeyPlugin.run(probeCase, ctx));
  }
  return { judgement: journeyPlugin.judge(rule, observations), calls, cases };
}

describe("journeys", () => {
  it("runs the steps in order as each test user, with seeded ids, user ids and markers filled in", async () => {
    const { calls } = await run(DOUBLE_BOOKING, [
      { status: 201, body: [{ id: "booking-1" }] },
      { status: 409, body: { message: "slot taken" } },
    ]);
    expect(calls.map((call) => call.persona)).toEqual(["vr_a", "vr_b"]);
    expect(calls[0]?.options.body).toEqual({
      slot_id: "slot-1",
      user_id: "user-a",
      note: "VR-journey-no-double-booking-A",
    });
    expect(calls[1]?.options.body).toEqual({ slot_id: "slot-1", user_id: "user-b" });
  });

  it("fails when the step under test does what the rule forbids", async () => {
    const { judgement } = await run(DOUBLE_BOOKING, [
      { status: 201, body: [{ id: "booking-1" }] },
      { status: 201, body: [{ id: "booking-2" }] },
    ]);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain("Step 2: vr_b sent POST supabase:/rest/v1/bookings");
  });

  it("holds when the step under test is refused", async () => {
    const { judgement } = await run(DOUBLE_BOOKING, [
      { status: 201, body: [{ id: "booking-1" }] },
      { status: 409, body: {} },
    ]);
    expect(judgement.outcome).toBe("not_reproduced");
  });

  it("isn't tested, and stops, when a set-up step doesn't succeed", async () => {
    const { judgement, calls } = await run(DOUBLE_BOOKING, [{ status: 403, body: {} }]);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("Step 1");
    expect(calls).toHaveLength(1);
  });

  it("carries a saved value into a later request", async () => {
    const rule: JourneyRule = {
      id: "refund-once",
      type: "journey",
      steps: [
        {
          as: "vr_a",
          request: "POST supabase:/rest/v1/orders",
          body: { total: 10 },
          expect: { status: "2xx" },
          save: { order: "id" },
        },
        {
          as: "vr_a",
          request: "GET supabase:/rest/v1/refunds?order_id=eq.{order}",
          fail_if: { rows_more_than: 1 },
        },
      ],
    };
    const { calls, judgement } = await run(rule, [
      { status: 201, body: [{ id: 42 }] },
      { status: 200, body: [{ id: 1 }, { id: 2 }] },
    ]);
    expect(calls[1]?.options.query).toBe("order_id=eq.42");
    expect(judgement.outcome).toBe("proven_fail");
  });

  it("isn't tested when a later step needs a value nothing saved", async () => {
    const rule: JourneyRule = {
      id: "typo",
      type: "journey",
      steps: [{ as: "vr_a", request: "GET supabase:/rest/v1/orders?id=eq.{ordr}", fail_if: { status: "2xx" } }],
    };
    const { judgement, calls } = await run(rule, []);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("{ordr}");
    expect(calls).toHaveLength(0);
  });

  it("refuses a journey with nothing to test", async () => {
    const rule: JourneyRule = {
      id: "no-check",
      type: "journey",
      steps: [{ as: "vr_a", request: "GET supabase:/rest/v1/orders", expect: { status: 200 } }],
    };
    const { judgement } = await run(rule, [{ status: 200, body: [] }]);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("fail_if");
  });

  it("keeps each run's saved values apart", async () => {
    const first = await run(DOUBLE_BOOKING, [
      { status: 201, body: [{ id: "booking-1" }] },
      { status: 201, body: [{ id: "booking-2" }] },
    ]);
    const second = await run(DOUBLE_BOOKING, [
      { status: 201, body: [{ id: "booking-3" }] },
      { status: 409, body: {} },
    ]);
    expect(first.judgement.outcome).toBe("proven_fail");
    expect(second.judgement.outcome).toBe("not_reproduced");
  });
});

describe("step conditions", () => {
  const response = { status: 200, body: [{ status: "refunded", amount: 10 }], markers: ["VR-r-A"] };

  it("needs every part given to hold", () => {
    expect(conditionMet({ status: "2xx", body_has: { status: "refunded" } }, response)).toBe(true);
    expect(conditionMet({ status: "2xx", body_has: { status: "open" } }, response)).toBe(false);
    expect(conditionMet({ body_has: { amount: "10" } }, response)).toBe(true);
    expect(conditionMet({ contains_marker_of: "vr_a" }, response)).toBe(true);
    expect(conditionMet({ contains_marker_of: "vr_b" }, response)).toBe(false);
    expect(conditionMet({ rows_more_than: 0 }, response)).toBe(true);
    expect(conditionMet({ rows_more_than: 1 }, response)).toBe(false);
  });
});
