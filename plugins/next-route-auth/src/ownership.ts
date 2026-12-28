import { randomBytes } from "node:crypto";
import {
  failedObservation,
  makeObservation,
  type AppModel,
  type ProbeCase,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
} from "@validationroom/core";
import { noAnswer } from "./no-answer.js";

// The ownership rule: a record one user makes through the app can't be read,
// changed or deleted by another user. For an app with its own sign-in and no
// Supabase project, where there is no database to look in. Two made-up users
// are signed in through the app (see app-auth.ts in core). Then:
//
//   1. user_a makes a record whose body holds a marker, and reads it back.
//      This is the control: if it fails, the rule is not tested.
//   2. user_b reads the record. The marker in the answer is a failure.
//   3. user_b changes the record to hold a second marker. user_a reads it
//      again: the second marker in the answer is a failure.
//   4. user_b deletes the record. user_a reads it again: the record gone is
//      a failure.
//
// A status code alone never decides. The marker, and what user_a sees
// afterwards, do. No answer from the app is kept: the observation records
// which of read, change and delete got through, and nothing else.

const OWNER = "user_a";
const OTHER = "user_b";

interface Step {
  method: string;
  path: string;
}

interface OwnershipPlan {
  create?: Step;
  read?: Step;
  change?: Step;
  remove?: Step;
  body: Record<string, unknown>;
  /** Where the id is, when the rule says. Otherwise it is looked for. */
  recordId?: string;
  problem?: string;
}

function parseStep(text: string, name: string, methods: string[], needsId: boolean): Step | string {
  const match = /^([A-Z]+)\s+(\/\S*)$/.exec(text.trim());
  if (match?.[1] === undefined || match[2] === undefined || !methods.includes(match[1])) {
    return `${name} is "${text}". Write it as "${methods[0] ?? "GET"} /path${needsId ? "/{id}" : ""}".`;
  }
  if (needsId && !match[2].includes("{id}")) {
    return `${name} is "${text}", which has no {id} in it, so it can't name the record.`;
  }
  return { method: match[1], path: match[2] };
}

/** The body with every "{marker}" replaced, at any depth. */
export function withMarker(value: unknown, marker: string): unknown {
  if (typeof value === "string") {
    return value.split("{marker}").join(marker);
  }
  if (Array.isArray(value)) {
    return value.map((item) => withMarker(item, marker));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, withMarker(item, marker)]),
    );
  }
  return value;
}

/** The value at a dotted path of field names, when it is a string or a number. */
export function idAt(body: unknown, path: string): string | undefined {
  let value: unknown = body;
  for (const part of path.split(".")) {
    if (value === null || typeof value !== "object") {
      return undefined;
    }
    value = (value as Record<string, unknown>)[part];
  }
  return typeof value === "string" && value.length > 0
    ? value
    : typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : undefined;
}

const ID_NAMES = ["id", "_id", "uuid"];

/**
 * The new record's id when the rule doesn't say where it is: at the top of the
 * answer, or in the one part of it that holds the marker, or in the only part
 * with an id. Two parts with an id and no marker is a guess, so none is taken.
 */
export function findId(body: unknown, marker: string): string | undefined {
  const own = (value: unknown): string | undefined =>
    ID_NAMES.map((name) => idAt(value, name)).find((id) => id !== undefined);
  const top = own(body);
  if (top !== undefined || body === null || typeof body !== "object") {
    return top;
  }
  const parts = Object.values(body as Record<string, unknown>)
    .map((value) => (Array.isArray(value) && value.length === 1 ? (value[0] as unknown) : value))
    .flatMap((value) => {
      const id = own(value);
      return id === undefined ? [] : [{ id, marked: JSON.stringify(value).includes(marker) }];
    });
  const marked = parts.filter((part) => part.marked);
  return marked.length === 1 ? marked[0]?.id : parts.length === 1 ? parts[0]?.id : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const ok = (status: number): boolean => status >= 200 && status < 300;

/** "read", "read and change", "read, change and delete". */
function inWords(steps: string[]): string {
  return steps.length <= 1 ? steps.join("") : `${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1] ?? ""}`;
}

export const ownershipPlugin: ProbePlugin = {
  id: "vr/ownership",
  version: "0.2.0",
  handles: ["ownership"],
  permissions: { targets: ["app-http"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "ownership") {
      return [];
    }
    const create = parseStep(rule.create, "create", ["POST", "PUT"], false);
    const read = parseStep(rule.read, "read", ["GET"], true);
    const change =
      rule.change === undefined ? undefined : parseStep(rule.change, "change", ["PATCH", "PUT", "POST"], true);
    const remove =
      rule.delete === undefined ? undefined : parseStep(rule.delete, "delete", ["DELETE", "POST"], true);
    const problem =
      [create, read, change, remove].find((step): step is string => typeof step === "string") ??
      (JSON.stringify(rule.body ?? {}).includes("{marker}")
        ? undefined
        : 'body has no "{marker}" in it, so there would be nothing to look for. Put "{marker}" where made-up text can go.');
    const params: OwnershipPlan = {
      ...(typeof create === "object" ? { create } : {}),
      ...(typeof read === "object" ? { read } : {}),
      ...(typeof change === "object" ? { change } : {}),
      ...(typeof remove === "object" ? { remove } : {}),
      body: rule.body ?? {},
      ...(rule.record_id === undefined ? {} : { recordId: rule.record_id }),
      ...(problem === undefined ? {} : { problem }),
    };
    return [
      {
        id: `ownership:${rule.read}`,
        rule: rule.id,
        persona: OTHER,
        description: `${OTHER} tries to reach a record ${OWNER} made with ${rule.create}`,
        params: params as unknown as Record<string, unknown>,
      },
    ];
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as OwnershipPlan;
    const { create, read } = params;
    const request = read === undefined ? "ownership" : `${read.method} ${read.path}`;
    if (params.problem !== undefined || create === undefined || read === undefined) {
      return failedObservation(probeCase, "ownership", request, params.problem ?? "The rule could not be read.");
    }

    const owner = context.http.as(OWNER);
    const other = context.http.as(OTHER);
    const json = { "Content-Type": "application/json", Accept: "application/json" };
    const first = `vr-own-${randomBytes(9).toString("hex")}`;
    const second = `vr-own-${randomBytes(9).toString("hex")}`;

    // 1. The control: the owner makes a record and can read it back.
    const made = await owner.request({
      method: create.method,
      path: create.path,
      headers: json,
      body: JSON.stringify(withMarker(params.body, first)),
    });
    if (!ok(made.status)) {
      return failedObservation(
        probeCase,
        "ownership",
        request,
        `${create.method} ${create.path} answered ${OWNER} with HTTP ${made.status}, so no record was made to test with.` +
          (made.status === 401 || made.status === 403 ? " The app didn't take the test user's session as signed in." : ""),
      );
    }
    const answer = parseJson(made.body);
    const id = params.recordId === undefined ? findId(answer, first) : idAt(answer, params.recordId);
    if (id === undefined) {
      return failedObservation(
        probeCase,
        "ownership",
        request,
        `The answer to ${create.method} ${create.path} has no ${params.recordId === undefined ? "id that could be found" : `"${params.recordId}" field`}, so the new record's id isn't known. ` +
          "Say where it is with record_id.",
      );
    }
    const at = (step: { path: string }): string => step.path.split("{id}").join(encodeURIComponent(id));
    const ownRead = await owner.request({ method: read.method, path: at(read), headers: json });
    if (!ok(ownRead.status) || !ownRead.body.includes(first)) {
      return failedObservation(
        probeCase,
        "ownership",
        request,
        `${OWNER} made a record but ${read.method} ${read.path} didn't show it back (HTTP ${ownRead.status}), ` +
          "so there is nothing to compare what another user sees against.",
      );
    }

    const found: string[] = [];

    // 2. The other user reads it.
    const otherRead = await other.request({ method: read.method, path: at(read), headers: json });
    if (otherRead.body.includes(first)) {
      found.push("read");
    }

    // 3. The other user changes it; the owner looks again.
    if (params.change !== undefined) {
      await other.request({
        method: params.change.method,
        path: at(params.change),
        headers: json,
        body: JSON.stringify(withMarker(params.body, second)),
      });
      const after = await owner.request({ method: read.method, path: at(read), headers: json });
      if (after.body.includes(second)) {
        found.push("change");
      }
    }

    // 4. The other user deletes it; the owner looks again.
    if (params.remove !== undefined) {
      await other.request({ method: params.remove.method, path: at(params.remove), headers: json });
      const after = await owner.request({ method: read.method, path: at(read), headers: json });
      const still = ok(after.status) && (after.body.includes(first) || after.body.includes(second));
      // Gone only counts when the app answered plainly that it isn't there.
      if (!still && (after.status === 404 || after.status === 410 || ok(after.status))) {
        found.push("delete");
      }
    }

    // The owner clears up their own record. Whether it works changes nothing.
    if (params.remove !== undefined && !found.includes("delete")) {
      await owner.request({ method: params.remove.method, path: at(params.remove), headers: json }).catch(() => undefined);
    }

    // Only which steps got through is kept, never an answer or a marker.
    return {
      ...makeObservation({ probeCase, operation: "ownership", request, status: otherRead.status }),
      markers: found,
      count: found.length,
    };
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "ownership") {
      return { outcome: "not_tested", reason: "The plugin only judges ownership rules." };
    }
    const observation = observations[0];
    if (observation === undefined) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }
    if (observation.error !== undefined) {
      return {
        outcome: "not_tested",
        reason: /fetch failed|ECONNREFUSED/i.test(observation.error) ? noAnswer(observation) : observation.error,
      };
    }
    const tried = ["read", ...(rule.change === undefined ? [] : ["change"]), ...(rule.delete === undefined ? [] : ["delete"])];
    if (observation.markers.length > 0) {
      const did = observation.markers
        .map((step) =>
          step === "read"
            ? `read it with ${rule.read}`
            : step === "change"
              ? `changed it with ${rule.change ?? "the change request"}`
              : `deleted it with ${rule.delete ?? "the delete request"}`,
        )
        .join(", and ");
      return {
        outcome: "proven_fail",
        detail: `${OWNER} made a record with ${rule.create}. ${OTHER}, a different signed-in user, ${did}.`,
        evidence_case: observation.case,
      };
    }
    return {
      outcome: "not_reproduced",
      detail:
        `${OWNER} made a record with ${rule.create} and could read it back. ` +
        `${OTHER}, a different signed-in user, tried to ${inWords(tried)} it and couldn't.`,
    };
  },
};
