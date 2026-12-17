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

// The private_content rule: a page or route must not show private content to a
// visitor who isn't signed in. The plugin fetches each route as an anonymous
// caller and looks in the answer for the strings the rule lists. Strings are
// either made-up text the owner knows is private test data, or, with a
// Supabase project, `marker:<table>`, the made-up marker the seed step wrote
// into that table. The answer's text is never kept: the observation records
// which listed string was found, by its place in the list, and nothing around it.

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

interface ContentPlan {
  method: string;
  path: string;
  strings: string[];
  problem?: string;
}

function parseRoute(route: string): { method: string; path: string; problem?: string } {
  const match = /^([A-Z]+)\s+(\/\S*)$/.exec(route.trim());
  if (match?.[1] === undefined || match[2] === undefined || !METHODS.has(match[1])) {
    return {
      method: "GET",
      path: "/",
      problem: `Route "${route}" is not written as "METHOD /path".`,
    };
  }
  return { method: match[1], path: match[2] };
}

export const privateContentPlugin: ProbePlugin = {
  id: "vr/private-content",
  version: "0.1.0",
  handles: ["private_content"],
  permissions: { targets: ["app-http"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "private_content") {
      return [];
    }
    return rule.routes.map((route) => {
      const parsed = parseRoute(route);
      return {
        id: `content:${parsed.method}:${parsed.path}`,
        rule: rule.id,
        persona: "anon",
        description: `a visitor who isn't signed in calls ${parsed.method} ${parsed.path}`,
        params: {
          method: parsed.method,
          path: parsed.path,
          strings: rule.must_not_contain,
          ...(parsed.problem === undefined ? {} : { problem: parsed.problem }),
        } satisfies ContentPlan,
      };
    });
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as ContentPlan;
    const request = `${params.method} ${params.path}`;
    if (params.problem !== undefined) {
      return failedObservation(probeCase, params.method, request, params.problem);
    }

    // `marker:<table>` becomes the made-up text the seed step wrote into it.
    const needles: string[] = [];
    for (const entry of params.strings) {
      const marker = /^marker:(.+)$/.exec(entry);
      if (marker?.[1] === undefined) {
        needles.push(entry);
        continue;
      }
      const values = (context.seeded ?? [])
        .filter((row) => row.table === marker[1] || row.table.endsWith(`.${marker[1]}`))
        .map((row) => row.value);
      if (values.length === 0) {
        return failedObservation(
          probeCase,
          params.method,
          request,
          `No made-up rows were written to ${marker[1]}, so there is no marker to look for. ` +
            "Without a Supabase project, list the text itself.",
        );
      }
      needles.push(...values);
    }

    const response = await context.http.as("anon").request({
      method: params.method,
      path: params.path.replace(/\*/g, "validationroom"),
      headers: { Accept: "text/html,application/json" },
    });

    const text = response.body;
    const found = needles
      .map((needle, index) => ({ needle, index }))
      .filter(({ needle }) => needle.length > 0 && text.includes(needle))
      .map(({ index }) => `must_not_contain[${index}]`);

    // Only the places in the list are kept, never the answer or the matched text.
    return {
      ...makeObservation({
        probeCase,
        operation: params.method,
        request,
        status: response.status,
      }),
      markers: found,
      count: found.length,
    };
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "private_content") {
      return { outcome: "not_tested", reason: "The plugin only judges private_content rules." };
    }
    if (observations.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }

    const leaked = observations.find((observation) => observation.markers.length > 0);
    if (leaked !== undefined) {
      const which = leaked.markers.join(", ");
      return {
        outcome: "proven_fail",
        detail:
          `${leaked.request} showed text from the rule's list (${which}) ` +
          `to a visitor who isn't signed in (HTTP ${leaked.status ?? "no response"}).`,
        evidence_case: leaked.case,
      };
    }

    const unclear = observations.find(
      (observation) =>
        observation.error !== undefined ||
        observation.status === null ||
        observation.status === 404 ||
        observation.status >= 500,
    );
    if (unclear !== undefined) {
      if (unclear.error !== undefined || unclear.status === null) {
        return { outcome: "not_tested", reason: noAnswer(unclear) };
      }
      const why =
        unclear.status === 404
          ? "HTTP 404: the route isn't served at that method and path"
          : `HTTP ${unclear.status}: the app failed, so what it shows couldn't be told`;
      return { outcome: "not_tested", reason: `${unclear.request}: ${why}` };
    }

    const statuses = [...new Set(observations.map((observation) => observation.status))].join(", ");
    return {
      outcome: "not_reproduced",
      detail: `None of the listed text was in what a visitor who isn't signed in received (HTTP ${statuses}).`,
    };
  },
};
