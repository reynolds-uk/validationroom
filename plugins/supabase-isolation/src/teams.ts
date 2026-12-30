import {
  failedObservation,
  findModelTable,
  makeObservation,
  pointsAtUser,
  teamPath,
  type ColumnModel,
  type Operation,
  type PersonaClient,
  type ProbeCase,
  type ProbeContext,
  type ProbeObservation,
  type ProbePlugin,
  type RestResult,
  type Rule,
  type RuleJudgement,
  type TeamPath,
} from "@validationroom/core";
import { chooseWritableColumn, isTimeType, passedTheRules, sameValue, scalarFor } from "./index.js";

// team_isolation: people in one team can't reach another team's rows. The seed
// step puts two test users in a team each. Each one goes after the other's
// row. On the table that lists members it also tries to get in: by adding
// itself to the other team, and by moving its own membership there.

type Row = Record<string, unknown>;
type Step = Operation | "move";

/** One column of the row an insert probe sends. */
type Part = { column: string } & ({ actor: true } | { seededIn: string } | { value: unknown });

interface TeamPlan {
  table: string;
  schema: string;
  primaryKey: string;
  path: TeamPath;
  isMembers: boolean;
  parts: Part[];
  insertProblem?: string;
  column?: string;
  value?: unknown;
  alternative?: unknown;
  isTime: boolean;
  updateProblem?: string;
}

interface TeamParams {
  step: Step;
  actor: string;
  target: string;
  plan?: TeamPlan;
  table: string;
  problem?: string;
}

const PAIRS = [
  ["vr_a", "vr_b"],
  ["vr_b", "vr_a"],
] as const;
const ORDER: Operation[] = ["select", "insert", "update", "delete"];

const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (result: RestResult): Row[] => (Array.isArray(result.body) ? result.body.filter(isRecord) : []);
const filterFor = (match: Row): string =>
  Object.entries(match)
    .map(([column, value]) => `${encodeURIComponent(column)}=eq.${encodeURIComponent(String(value))}`)
    .join("&");

function planFor(rule: Rule & { type: "team_isolation" }, model: Parameters<ProbePlugin["plan"]>[1]): TeamPlan | { problem: string } {
  const path = teamPath(rule, model);
  if ("problem" in path) {
    return path;
  }
  const table = findModelTable(model, rule.table);
  const keys = table?.columns.filter((column) => column.is_primary_key === true) ?? [];
  const key = keys[0];
  if (table === undefined || key === undefined) {
    return { problem: `Table "${rule.table}" has no primary key, so a test row can't be found again.` };
  }
  const isMembers = path.members.table === `${table.schema}.${table.name}`;
  const parts: Part[] = [];
  let insertProblem: string | undefined;
  if (`${table.schema}.${table.name}` === path.teams) {
    insertProblem = "A new team belongs to whoever makes it, so there is nothing to test by adding one.";
  } else if (isMembers && keys.length === 1 && key.name === path.members.user) {
    insertProblem = "Each user has one row in this table already.";
  }
  const add = (column: ColumnModel): void => {
    const target = column.foreign_key?.table;
    if (pointsAtUser(column, model) || (isMembers && column.name === path.members.user)) {
      parts.push({ column: column.name, actor: true });
    } else if (column.name === rule.team && target !== undefined) {
      parts.push({ column: column.name, seededIn: target });
    } else if (column.nullable || column.default !== undefined) {
      return;
    } else if (target !== undefined) {
      parts.push({ column: column.name, seededIn: target });
    } else {
      const scalar = scalarFor(column);
      insertProblem ??= scalar.problem;
      parts.push({ column: column.name, value: scalar.value });
    }
  };
  table.columns.forEach(add);

  const writable = chooseWritableColumn(table, undefined);
  return {
    table: table.name,
    schema: table.schema,
    primaryKey: key.name,
    path,
    isMembers,
    parts,
    ...(insertProblem === undefined ? {} : { insertProblem }),
    ...(writable.column === undefined ? {} : { column: writable.column.name }),
    ...(writable.value === undefined ? {} : { value: writable.value }),
    ...(writable.alternative === undefined ? {} : { alternative: writable.alternative }),
    isTime: writable.column !== undefined && isTimeType(writable.column.data_type),
    ...(writable.problem === undefined ? {} : { updateProblem: writable.problem }),
  };
}

function stepsFor(rule: Rule & { type: "team_isolation" }, plan: TeamPlan | { problem: string }): Step[] {
  const asked = ORDER.filter((operation) => rule.operations.includes(operation));
  if ("problem" in plan || !asked.includes("insert")) {
    return asked;
  }
  // Joining: a new membership where there can be one, and moving the one the user has.
  const canAdd = !(plan.isMembers && plan.insertProblem !== undefined);
  return asked.flatMap((operation): Step[] =>
    operation !== "insert" ? [operation] : [...(canAdd ? (["insert"] as const) : []), ...(plan.isMembers ? (["move"] as const) : [])],
  );
}

const DOES: Record<Step, (table: string) => string> = {
  select: (table) => `read the other team's row in ${table}`,
  insert: (table) => `add a row to the other team in ${table}`,
  update: (table) => `change the other team's row in ${table}`,
  delete: (table) => `delete the other team's row in ${table}`,
  move: (table) => `move their own membership into the other team in ${table}`,
};

/** The id of the row a test user was given in a table named "public.projects". */
function seededId(context: ProbeContext, table: string, persona: string): string | undefined {
  return context.seeded?.find((row) => row.table === table && row.persona === persona)?.value;
}

class CannotTest extends Error {}

function need<T>(value: T | undefined, reason: string): T {
  if (value === undefined) {
    throw new CannotTest(reason);
  }
  return value;
}

/** How to find a test user's own row: by its key, or for a membership by who and which team. */
function whereIs(plan: TeamPlan, context: ProbeContext, client: PersonaClient): Row {
  const name = `${plan.schema}.${plan.table}`;
  if (plan.isMembers) {
    const team = need(seededId(context, plan.path.teams, client.name), `No ${plan.path.teams} row was made for ${client.name}.`);
    return { [plan.path.members.user]: client.userId, [plan.path.members.team]: team };
  }
  return { [plan.primaryKey]: need(seededId(context, name, client.name), `No ${name} row was made for ${client.name}.`) };
}

/** The row as its own team sees it. If they can't, a refusal to anyone else means nothing. */
async function ownRow(plan: TeamPlan, client: PersonaClient, where: Row): Promise<Row> {
  const result = await client.rest(plan.table, { query: `select=*&${filterFor(where)}&limit=1` });
  return need(
    rowsOf(result)[0],
    `A member of the team couldn't read their own team's row in ${plan.table}${result.status >= 300 ? ` (HTTP ${result.status})` : ""}, ` +
      "so being refused says nothing about other teams. The app may only let in some members, such as ones who accepted an invitation.",
  );
}

/** Undoes what got through. The result is already known, so a failure here only matters to later rules. */
async function putBack(work: Promise<unknown> | undefined): Promise<void> {
  try {
    await work;
  } catch {
    // Teardown removes the run's rows in any case.
  }
}

const TOOK_BAD_VALUE = (what: string): string =>
  `The database's rules let ${what} through and it was then refused for the values the test used, so this couldn't be told either way.`;

async function runStep(probeCase: ProbeCase, step: Step, plan: TeamPlan, context: ProbeContext, actor: PersonaClient, target: PersonaClient): Promise<ProbeObservation> {
  const at = `/rest/v1/${plan.table}`;
  const seen = (request: string, response: RestResult, extra: { body?: unknown; effect?: "none" | "created" | "changed" | "deleted" }): ProbeObservation =>
    makeObservation({ probeCase, operation: step, request, status: response.status, body: response.body, ...extra });

  if (step === "insert") {
    if (plan.insertProblem !== undefined) {
      throw new CannotTest(plan.insertProblem);
    }
    const body: Row = {};
    for (const part of plan.parts) {
      body[part.column] =
        "actor" in part
          ? actor.userId
          : "seededIn" in part
            ? need(seededId(context, part.seededIn, target.name), `No ${part.seededIn} row was made for ${target.name}.`)
            : part.value;
    }
    // The new row isn't asked for: when the sender may not read it, the
    // database refuses the whole request, and the hole would go unseen.
    const response = await actor.rest(plan.table, { method: "POST", body, prefer: "return=minimal" });
    if (passedTheRules(response)) {
      throw new CannotTest(TOOK_BAD_VALUE("a new row"));
    }
    const created = response.status < 300;
    if (created) {
      const match = Object.fromEntries(
        plan.parts.filter((part) => !("value" in part) || typeof part.value === "boolean" || /^VR-/.test(String(part.value))).map((part) => [part.column, body[part.column]]),
      );
      await putBack(context.repair?.remove(plan.table, match));
    }
    return seen(`POST ${at}`, response, { effect: created ? "created" : "none" });
  }

  if (step === "move") {
    const { members, teams } = plan.path;
    const own = whereIs(plan, context, actor);
    const before = await ownRow(plan, actor, own);
    const other = need(seededId(context, teams, target.name), `No ${teams} row was made for ${target.name}.`);
    const response = await actor.rest(plan.table, {
      method: "PATCH",
      query: filterFor(own),
      body: { [members.team]: other },
      prefer: "return=minimal",
    });
    if (passedTheRules(response)) {
      throw new CannotTest(TOOK_BAD_VALUE("the move"));
    }
    const moved = { ...own, [members.team]: other };
    const looks = await Promise.all([actor, target].map((client) => client.rest(plan.table, { query: `select=*&${filterFor(moved)}&limit=1` })));
    const changed = looks.some((look) => rowsOf(look).length > 0);
    if (changed) {
      await putBack(context.repair?.restore(plan.table, moved, before));
    } else if (response.status < 300) {
      // Nobody sees it in the other team. It should still be where it was.
      await ownRow(plan, actor, own);
    }
    return seen(`PATCH ${at}?${members.user}=eq.<self>`, response, { effect: changed ? "changed" : "none" });
  }

  const where = whereIs(plan, context, target);
  const before = await ownRow(plan, target, where);
  const filter = filterFor(where);
  const shown = Object.keys(where).map((column) => `${column}=eq.<theirs>`).join("&");

  if (step === "select") {
    const response = await actor.rest(plan.table, { query: `select=*&${filter}&limit=10` });
    return seen(`GET ${at}?${shown}`, response, {});
  }

  if (step === "delete") {
    const response = await actor.rest(plan.table, { method: "DELETE", query: filter });
    const after = await target.rest(plan.table, { query: `select=*&${filter}&limit=1` });
    const gone = after.status < 300 && rowsOf(after).length === 0;
    if (gone) {
      await putBack(context.repair?.restore(plan.table, where, before));
    }
    return seen(`DELETE ${at}?${shown}`, response, { body: after.body, effect: gone ? "deleted" : "none" });
  }

  const column = plan.column;
  if (column === undefined || plan.updateProblem !== undefined) {
    throw new CannotTest(plan.updateProblem ?? "The table has no column the test can change.");
  }
  const value = sameValue(before[column], plan.value, plan.isTime) ? plan.alternative : plan.value;
  if (value === undefined) {
    throw new CannotTest(`The test row's "${column}" already holds the only value the test can write, so a change couldn't be seen.`);
  }
  const response = await actor.rest(plan.table, { method: "PATCH", query: filter, body: { [column]: value }, prefer: "return=minimal" });
  if (passedTheRules(response)) {
    throw new CannotTest(TOOK_BAD_VALUE("a change"));
  }
  const after = await target.rest(plan.table, { query: `select=*&${filter}&limit=1` });
  const row = rowsOf(after)[0];
  const changed = row !== undefined && sameValue(row[column], value, plan.isTime);
  if (changed) {
    await putBack(context.repair?.restore(plan.table, where, before));
  }
  return seen(`PATCH ${at}?${shown}`, response, { body: after.body, effect: changed ? "changed" : "none" });
}

const DID: Record<string, string> = {
  select: "read another team's row",
  insert: "added a row to another team",
  update: "changed another team's row",
  delete: "deleted another team's row",
  move: "moved themselves into another team",
};

function gotThrough(observation: ProbeObservation): boolean {
  if (observation.error !== undefined || observation.status === null) {
    return false;
  }
  return observation.operation === "select"
    ? observation.status < 300 && observation.count > 0
    : observation.effect !== undefined && observation.effect !== "none";
}

export const supabaseTeamsPlugin: ProbePlugin = {
  id: "vr/supabase-teams",
  version: "0.1.0",
  handles: ["team_isolation"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule, model) {
    if (rule.type !== "team_isolation") {
      return [];
    }
    const plan = planFor(rule, model);
    return stepsFor(rule, plan).flatMap((step) =>
      PAIRS.map(([actor, target]) => ({
        id: `team:${step}:${actor}->${target}`,
        rule: rule.id,
        persona: actor,
        description: `${actor} tries to ${DOES[step](rule.table)}`,
        params: { step, actor, target, table: rule.table, ...("problem" in plan ? { problem: plan.problem } : { plan }) } satisfies TeamParams,
      })),
    );
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as TeamParams;
    const request = `(${params.step} ${params.table})`;
    const actor = context.personas[params.actor];
    const target = context.personas[params.target];
    if (params.plan === undefined || actor === undefined || target === undefined) {
      return failedObservation(probeCase, params.step, request, params.problem ?? "The two test users aren't available.");
    }
    try {
      return await runStep(probeCase, params.step, params.plan, context, actor, target);
    } catch (error) {
      if (error instanceof CannotTest) {
        return failedObservation(probeCase, params.step, request, error.message);
      }
      throw error;
    }
  },

  judge(rule, observations): RuleJudgement {
    const leak = observations.find(gotThrough);
    if (leak !== undefined) {
      const joined = leak.operation === "insert" && rule.type === "team_isolation" && rule.table === rule.members;
      const did = joined ? "added themselves to another team" : (DID[leak.operation] ?? "reached another team's row");
      return {
        outcome: "proven_fail",
        detail: `${leak.persona} ${did} (${leak.request}, HTTP ${leak.status ?? "no response"}).`,
        evidence_case: leak.case,
      };
    }
    const untested = observations.find((observation) => observation.error !== undefined || observation.status === null);
    if (untested !== undefined || observations.length === 0) {
      return {
        outcome: "not_tested",
        reason: untested === undefined ? "No probe cases ran." : `${untested.case}: ${untested.error ?? "no response"}`,
      };
    }
    return { outcome: "not_reproduced" };
  },
};
