import type { JourneyRule, JourneyStep, Rule, StepCondition } from "../types/contract.js";
import type { AppModel } from "../types/app-model.js";
import { fillIds, parseBody, parseStatus, planRequest, statusMatches, TAGS } from "./checks.js";
import { failedObservation, makeObservation } from "./observation.js";
import type { ProbeContext } from "../context.js";
import type { ProbeCase, ProbeObservation, ProbePlugin, RuleJudgement } from "./types.js";

// Journeys (rule type `journey`, docs/checks.md): a check in several steps,
// run in order as one or more test users, with values carried from one step to
// the next. It lets an owner's intent that takes more than one request be
// proven the same way as everything else, such as "a slot can't be booked
// twice" or "a refund can't be claimed twice". Steps with `expect` set the
// journey up and must succeed; steps with `fail_if` are what's tested. The
// judge is pure, and a journey that can't be set up is not_tested, never a pass.

const SKIPPED = "Skipped: an earlier step of this journey";

interface StepPlan {
  index: number;
  step: JourneyStep;
  table?: string;
  problem?: string;
}

interface JourneyState {
  values: Map<string, unknown>;
  stopped?: string;
}

// One state per journey per run. The runner gives each rule's cases the same
// context object, in order, so the state lives as long as that object.
const states = new WeakMap<object, Map<string, JourneyState>>();

function stateFor(context: ProbeContext, rule: string): JourneyState {
  let byRule = states.get(context);
  if (byRule === undefined) {
    byRule = new Map();
    states.set(context, byRule);
  }
  let state = byRule.get(rule);
  if (state === undefined) {
    state = { values: new Map() };
    byRule.set(rule, state);
  }
  return state;
}

function conditionProblem(condition: StepCondition | undefined, name: string): string | undefined {
  if (condition === undefined) {
    return undefined;
  }
  if (
    condition.status === undefined &&
    condition.contains_marker_of === undefined &&
    condition.body_has === undefined &&
    condition.rows_more_than === undefined
  ) {
    return `${name} needs status, contains_marker_of, body_has or rows_more_than.`;
  }
  if (condition.status !== undefined && parseStatus(condition.status) === undefined) {
    return `${name}.status "${String(condition.status)}" isn't a status code, a class such as 2xx, or a list of them.`;
  }
  return undefined;
}

/** Rows in a response: the list itself, one object as one row, or none. */
function rowsOf(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) {
    return body.filter(
      (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
    );
  }
  return typeof body === "object" && body !== null ? [body as Record<string, unknown>] : [];
}

function sameValue(left: unknown, right: unknown): boolean {
  if (typeof left === "number" || typeof right === "number") {
    return Number(left) === Number(right);
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Pure: whether a response meets a condition. Every part given must hold. */
export function conditionMet(
  condition: StepCondition,
  response: { status: number; body: unknown; markers: readonly string[] },
): boolean {
  if (condition.status !== undefined && !statusMatches(condition.status, response.status)) {
    return false;
  }
  if (condition.contains_marker_of !== undefined) {
    const tag = TAGS[condition.contains_marker_of];
    if (tag === undefined || !response.markers.some((marker) => marker.endsWith(`-${tag}`))) {
      return false;
    }
  }
  const rows = rowsOf(response.body);
  if (condition.body_has !== undefined) {
    const wanted = Object.entries(condition.body_has);
    if (!rows.some((row) => wanted.every(([key, value]) => sameValue(row[key], value)))) {
      return false;
    }
  }
  if (condition.rows_more_than !== undefined && !(rows.length > condition.rows_more_than)) {
    return false;
  }
  return true;
}

/** Puts saved values, test users' ids and markers into a string. Unknown names are left for the caller to report. */
function fill(text: string, values: ReadonlyMap<string, unknown>, marker: string): string {
  return text
    .replace(/\{marker\}/g, marker)
    .replace(NAME, (whole, name: string) => (values.has(name) ? String(values.get(name)) : whole));
}

/** {name} for a saved value, {vr_a.id} for a seeded row's id, {vr_a.user} for a test user's id. */
const NAME = /\{([A-Za-z_][A-Za-z0-9_]*(?:\.(?:id|user))?)\}/g;

function fillBody(
  value: unknown,
  values: ReadonlyMap<string, unknown>,
  marker: string,
): unknown {
  if (typeof value === "string") {
    // A string that is only a saved name keeps the saved value's type.
    const whole = /^\{([A-Za-z_][A-Za-z0-9_]*(?:\.(?:id|user))?)\}$/.exec(value);
    if (whole?.[1] !== undefined && values.has(whole[1])) {
      return values.get(whole[1]);
    }
    return fill(value, values, marker);
  }
  if (Array.isArray(value)) {
    return value.map((item) => fillBody(item, values, marker));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fillBody(item, values, marker)]),
    );
  }
  return value;
}

function unfilled(text: string): string | undefined {
  return /\{([A-Za-z_][A-Za-z0-9_.]*)\}/.exec(text)?.[1];
}

/** The first name in a body that nothing filled in. */
function unfilledInBody(value: unknown): string | undefined {
  if (typeof value === "string") {
    return unfilled(value);
  }
  if (Array.isArray(value)) {
    return value.map(unfilledInBody).find((name) => name !== undefined);
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).map(unfilledInBody).find((name) => name !== undefined);
  }
  return undefined;
}

function markerFor(rule: string, persona: string): string {
  const tag = TAGS[persona] ?? "ANON";
  return `VR-journey-${rule.replace(/[^A-Za-z0-9_-]/g, "-")}-${tag}`;
}

async function send(
  context: ProbeContext,
  persona: string,
  method: string,
  target: "app" | "supabase",
  path: string,
  body: unknown,
): Promise<{ status: number; body: unknown } | { problem: string }> {
  if (target === "app") {
    const hasBody = !["GET", "HEAD", "OPTIONS"].includes(method);
    const response = await context.http.as(persona).request({
      method,
      path,
      headers: {
        Accept: "application/json",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    return { status: response.status, body: parseBody(response.body) };
  }
  const client = persona === "anon" ? context.anon : context.personas[persona];
  if (client === undefined) {
    return { problem: `The test user "${persona}" is not available.` };
  }
  const [tablePart = "", query] = path.slice("/rest/v1/".length).split("?");
  const restMethod = method as "GET" | "POST" | "PATCH" | "DELETE";
  const response = await client.rest(decodeURIComponent(tablePart), {
    method: restMethod,
    ...(query === undefined ? {} : { query }),
    ...(restMethod === "GET" || restMethod === "DELETE" ? {} : { body: body ?? {} }),
    ...(restMethod === "POST" || restMethod === "PATCH" ? { prefer: "return=representation" } : {}),
  });
  return { status: response.status, body: response.body };
}

export const journeyPlugin: ProbePlugin = {
  id: "vr/journeys",
  version: "0.1.0",
  handles: ["journey"],
  permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "journey") {
      return [];
    }
    const testsSomething = rule.steps.some((step) => step.fail_if !== undefined);
    return rule.steps.map((step, index) => {
      const request = planRequest(step.request);
      const problem =
        (testsSomething ? undefined : "A journey needs at least one step with fail_if.") ??
        request.problem ??
        (request.target === "serverfn"
          ? "A server function can be called from a check, not from a journey step, for now."
          : undefined) ??
        conditionProblem(step.expect, "expect") ??
        conditionProblem(step.fail_if, "fail_if") ??
        (step.expect !== undefined && step.fail_if !== undefined
          ? "A step has expect or fail_if, not both."
          : undefined);
      return {
        id: `journey:${rule.id}:${index + 1}`,
        rule: rule.id,
        persona: step.as,
        description: `step ${index + 1}, ${step.as}: ${step.request}`,
        params: {
          index,
          step,
          ...(rule.table === undefined ? {} : { table: rule.table }),
          ...(problem === undefined ? {} : { problem }),
        } satisfies StepPlan as unknown as Record<string, unknown>,
      };
    });
  },

  async run(probeCase, context): Promise<ProbeObservation> {
    const plan = probeCase.params as unknown as StepPlan;
    const step = plan.step;
    const state = stateFor(context, probeCase.rule);
    const label = `step ${plan.index + 1}`;
    if (state.stopped !== undefined) {
      return failedObservation(probeCase, "skip", step.request, `${SKIPPED} ${state.stopped}.`);
    }
    if (plan.problem !== undefined) {
      state.stopped = `couldn't run (${label})`;
      return failedObservation(probeCase, "plan", step.request, plan.problem);
    }

    const marker = markerFor(probeCase.rule, step.as);
    for (const [name, persona] of Object.entries(context.personas)) {
      state.values.set(`${name}.user`, persona.userId);
    }
    for (const row of context.seeded ?? []) {
      if (row.table === plan.table && row.persona !== undefined) {
        state.values.set(`${row.persona}.id`, row.value);
      }
    }
    const request = planRequest(fill(step.request, state.values, marker));
    const target = request.target === "serverfn" ? "app" : request.target;
    const withIds = fillIds(request.path, plan.table, context.seeded);
    if (typeof withIds !== "string") {
      state.stopped = `couldn't run (${label})`;
      return failedObservation(probeCase, request.method, step.request, withIds.problem);
    }
    const missing = unfilled(withIds);
    if (missing !== undefined) {
      state.stopped = `couldn't run (${label})`;
      return failedObservation(
        probeCase,
        request.method,
        step.request,
        `{${missing}} isn't a value an earlier step saved.`,
      );
    }

    const body = step.body === undefined ? undefined : fillBody(step.body, state.values, marker);
    const missingInBody = unfilledInBody(body);
    if (missingInBody !== undefined) {
      state.stopped = `couldn't run (${label})`;
      return failedObservation(
        probeCase,
        request.method,
        step.request,
        `{${missingInBody}} in the body isn't a value an earlier step saved.`,
      );
    }
    const response = await send(context, step.as, request.method, target, withIds, body);
    const shown = `${request.method} ${target === "supabase" ? "supabase:" : ""}${request.path}`;
    if ("problem" in response) {
      state.stopped = `couldn't run (${label})`;
      return failedObservation(probeCase, request.method, shown, response.problem);
    }

    const observation = makeObservation({
      probeCase,
      operation: request.method,
      request: shown,
      status: response.status,
      body: response.body,
    });

    // Only flow control here; the judge decides the outcome from the same facts.
    const seen = { status: response.status, body: response.body, markers: observation.markers };
    if (step.expect !== undefined && !conditionMet(step.expect, seen)) {
      state.stopped = `didn't do what the journey needs (${label})`;
    } else if (step.fail_if !== undefined && conditionMet(step.fail_if, seen)) {
      state.stopped = `already showed the rule broken (${label})`;
    } else if (step.save !== undefined) {
      const row = rowsOf(response.body)[0];
      for (const [name, field] of Object.entries(step.save)) {
        const value = row?.[field];
        if (value === undefined) {
          state.stopped = `couldn't save ${name} (${label})`;
          break;
        }
        state.values.set(name, value);
      }
    }
    return observation;
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "journey") {
      return { outcome: "not_tested", reason: "The plugin only judges journey rules." };
    }
    return judgeJourney(rule, observations);
  },
};

/** Pure: the journey's outcome from its steps' observations, in step order. */
export function judgeJourney(rule: JourneyRule, observations: ProbeObservation[]): RuleJudgement {
  let tested = false;
  for (const [index, step] of rule.steps.entries()) {
    const observation = observations[index];
    const label = `Step ${index + 1}`;
    if (observation === undefined) {
      return { outcome: "not_tested", reason: `${label} didn't run.` };
    }
    if (observation.error !== undefined || observation.status === null) {
      return { outcome: "not_tested", reason: `${label}: ${observation.error ?? "no response."}` };
    }
    const response = { status: observation.status, body: observation.body, markers: observation.markers };
    if (step.expect !== undefined && !conditionMet(step.expect, response)) {
      return {
        outcome: "not_tested",
        reason: `${label} (${step.as}: ${observation.request}) got HTTP ${observation.status}, which isn't what the journey needs to go on.`,
      };
    }
    if (step.fail_if !== undefined) {
      tested = true;
      if (conditionMet(step.fail_if, response)) {
        return {
          outcome: "proven_fail",
          detail: `${label}: ${step.as} sent ${observation.request} and got HTTP ${observation.status}, which breaks the rule.`,
          evidence_case: observation.case,
        };
      }
    }
    if (step.save !== undefined) {
      const row = rowsOf(observation.body)[0];
      const missing = Object.entries(step.save).find(([, field]) => row?.[field] === undefined);
      if (missing !== undefined) {
        return {
          outcome: "not_tested",
          reason: `${label}: the response had no "${missing[1]}" to save as ${missing[0]}.`,
        };
      }
    }
  }
  return tested
    ? { outcome: "not_reproduced" }
    : { outcome: "not_tested", reason: "No step with fail_if ran." };
}
