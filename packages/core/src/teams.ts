import type { AppModel, ColumnModel, TableModel } from "./types/app-model.js";
import type { TeamIsolationRule } from "./types/contract.js";

// Which table lists who is in which team, and how a row leads to its team.
// The seed step, the probe and the drafted rules all read it from here, so
// they can't disagree about what a team is.

/** The table that says who is in which team, and its two columns. */
export interface TeamMembers {
  table: string;
  user: string;
  team: string;
}

export interface TeamPath {
  /** The table with one row for each team, such as public.organizations. */
  teams: string;
  members: TeamMembers;
}

const MOST_STEPS = 4;
const USER_NAMES = ["user_id", "profile_id", "member_id", "account_id"];

function qualified(table: TableModel): string {
  return `${table.schema}.${table.name}`;
}

export function findModelTable(model: AppModel, name: string): TableModel | undefined {
  const [schema, table] = name.includes(".") ? name.split(".") : ["public", name];
  return model.tables.find((candidate) => candidate.schema === schema && candidate.name === table);
}

/** True for a column that points at a signed-in user, directly or through a profile table. */
export function pointsAtUser(column: ColumnModel, model: AppModel): boolean {
  const foreign = column.foreign_key;
  if (foreign === undefined) {
    return false;
  }
  if (foreign.table === "auth.users") {
    return true;
  }
  const target = findModelTable(model, foreign.table)?.columns.find((candidate) => candidate.name === foreign.column);
  return target?.foreign_key?.table === "auth.users";
}

/** True for a table with one row for each user, keyed by the user's id, such as public.profiles. */
export function isUserTable(table: TableModel): boolean {
  return table.columns.some(
    (column) => column.is_primary_key === true && column.foreign_key?.table === "auth.users",
  );
}

/** The column of a membership table that says who the member is. A column such as invited_by is only used when nothing else fits. */
export function memberColumn(table: TableModel, model: AppModel): string | undefined {
  const users = table.columns.filter((column) => pointsAtUser(column, model));
  const named = USER_NAMES.flatMap((name) => table.columns.filter((column) => column.name === name));
  return (
    named.find((column) => users.includes(column)) ??
    users.find((column) => column.is_primary_key === true) ??
    users.find((column) => !/_by$/.test(column.name)) ??
    named.find((column) => column.foreign_key === undefined && column.data_type === "uuid")
  )?.name;
}

/**
 * How many foreign keys lead from a column to a table: 1 when it points
 * straight at it. Users and their profiles are never a step on the way: a row
 * a person made isn't their team's because of who made it.
 */
export function stepsTo(model: AppModel, table: TableModel, column: string, goal: string): number | undefined {
  let edge = new Set([table.columns.find((candidate) => candidate.name === column)?.foreign_key?.table]);
  const seen = new Set<string>([qualified(table)]);
  for (let steps = 1; steps <= MOST_STEPS; steps += 1) {
    if (edge.has(goal)) {
      return steps;
    }
    const next = new Set<string | undefined>();
    for (const name of edge) {
      const through = name === undefined || seen.has(name) ? undefined : findModelTable(model, name);
      if (name === undefined || through === undefined || isUserTable(through)) {
        continue;
      }
      seen.add(name);
      through.columns
        .filter((candidate) => !pointsAtUser(candidate, model))
        .forEach((candidate) => next.add(candidate.foreign_key?.table));
    }
    edge = next;
  }
  return undefined;
}

/** Reads a team_isolation rule against the app: which table is the teams, and how members link to it. */
export function teamPath(rule: TeamIsolationRule, model: AppModel): TeamPath | { problem: string } {
  const table = findModelTable(model, rule.table);
  if (table === undefined) {
    return { problem: `Table "${rule.table}" is not in the app model. Run discover first.` };
  }
  const members = findModelTable(model, rule.members);
  if (members === undefined) {
    return { problem: `Table "${rule.members}", which the rule says lists the members, is not in the app model.` };
  }
  if (!table.columns.some((column) => column.name === rule.team)) {
    return { problem: `Table "${qualified(table)}" has no "${rule.team}" column.` };
  }
  const user = memberColumn(members, model);
  if (user === undefined) {
    return { problem: `Table "${qualified(members)}" has no column that points at a user, so it can't say who is in a team.` };
  }

  const found = members.columns
    .filter((column) => column.name !== user && !pointsAtUser(column, model))
    .flatMap((column) => {
      const teams = column.foreign_key?.table;
      if (teams === undefined || teams === qualified(members)) {
        return [];
      }
      const isTeams = teams === qualified(table) && column.foreign_key?.column === rule.team;
      const steps = isTeams ? 0 : stepsTo(model, table, rule.team, teams);
      return steps === undefined ? [] : [{ teams, team: column.name, steps }];
    })
    .sort((left, right) => left.steps - right.steps)[0];
  if (found === undefined) {
    return {
      problem:
        `No foreign keys lead from "${rule.team}" in ${qualified(table)} to a team that ${qualified(members)} lists members of. ` +
        "Check the rule's team and members, or write a journey.",
    };
  }
  return { teams: found.teams, members: { table: qualified(members), user, team: found.team } };
}
