import {
  failedObservation,
  makeObservation,
  type ProbeCase,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
} from "@validationroom/core";

/**
 * A small probe plugin for the `private` rule type. It asks the anonymous
 * client to read each table the rule names and reports a failure only when a
 * row comes back.
 *
 * It is deliberately short: it shows the shape of a plugin (plan, run, judge)
 * and nothing else.
 */
export const helloPlugin: ProbePlugin = {
  id: "example/hello",
  version: "0.1.0",
  handles: ["private"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule: Rule): ProbeCase[] {
    if (rule.type !== "private") {
      return [];
    }

    return rule.tables.map((table) => ({
      id: `hello:${table}`,
      rule: rule.id,
      persona: "anon",
      description: `anon tries to read ${table}`,
      params: { table },
    }));
  },

  async run(probeCase, context) {
    const table = String(probeCase.params?.["table"] ?? "");
    if (table.length === 0) {
      return failedObservation(probeCase, "select", "GET /rest/v1/", "The case names no table.");
    }

    const response = await context.anon.rest(table, { query: "select=*&limit=1" });
    return makeObservation({
      probeCase,
      operation: "select",
      request: `GET /rest/v1/${table}`,
      status: response.status,
      body: response.body,
    });
  },

  judge(_rule: Rule, observations): RuleJudgement {
    const leak = observations.find(
      (observation) =>
        observation.status !== null && observation.status < 300 && observation.count > 0,
    );
    if (leak !== undefined) {
      return {
        outcome: "proven_fail",
        detail: `anon read ${leak.count} row(s) from ${leak.case}.`,
        evidence_case: leak.case,
      };
    }

    const failed = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (failed !== undefined) {
      return { outcome: "not_tested", reason: failed.error ?? `${failed.case} got no response.` };
    }

    return { outcome: "not_reproduced" };
  },
};
