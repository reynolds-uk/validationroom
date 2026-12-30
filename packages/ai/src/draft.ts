import { findModelTable, isUserTable, memberColumn, pointsAtUser, stepsTo } from "@validationroom/core";
import type { AppModel, ColumnModel, Operation, Rule, TableModel } from "@validationroom/core";

// Rules drafted from the database schema alone, with no AI model. Used when
// there is no AI key, or with `init --no-ai`. It only proposes rules that the
// schema itself points to: a table with a column that holds the signed-in
// user's id is that user's data, a private storage bucket holds per-user files,
// and columns such as role or plan on a user's own row decide their access.
// It can't tell what the app is for, so it doesn't propose route rules or
// guess which shared tables should be public; an AI model, or the person, adds
// those.

const OWNER_NAMES = ["user_id", "owner_id", "profile_id", "created_by", "author_id", "account_id"];

const PROTECTED = new Set([
  "role",
  "roles",
  "user_role",
  "app_role",
  "is_admin",
  "admin",
  "is_super_admin",
  "is_superuser",
  "plan",
  "tier",
  "subscription_status",
  "subscription_tier",
  "subscription_plan",
  "credits",
  "credit",
  "credit_balance",
  "balance",
  "is_premium",
  "is_pro",
  "is_verified",
  "verified",
  "is_approved",
  "approved",
]);

const UUID_TYPES = new Set(["uuid", "text", "character varying"]);

function isAuthUser(column: ColumnModel): boolean {
  return column.foreign_key?.table === "auth.users";
}

function qualified(table: TableModel): string {
  return `${table.schema}.${table.name}`;
}

function words(name: string): string {
  return name.replace(/_/g, " ");
}

/** Tables whose primary key is the user's own id, such as public.profiles. */
function userKeyedTables(model: AppModel): Set<string> {
  const keyed = new Set<string>();
  for (const table of model.tables) {
    const id = table.columns.find((column) => column.name === "id");
    if (id !== undefined && id.is_primary_key === true && isAuthUser(id)) {
      keyed.add(qualified(table));
    }
  }
  return keyed;
}

/**
 * The column that holds the owning user's id, or undefined when the table
 * isn't per-user data. A foreign key to auth.users (directly, or to a table
 * keyed by the user's id) is certain; a uuid column with an owner-like name is
 * the usual convention when the migration left the key out.
 */
export function ownerColumn(table: TableModel, keyed: Set<string>): string | undefined {
  if (keyed.has(qualified(table))) {
    return "id";
  }
  const direct = table.columns.find(
    (column) => isAuthUser(column) && column.is_primary_key !== true,
  );
  if (direct !== undefined) {
    return direct.name;
  }
  const viaProfile = table.columns.find(
    (column) =>
      column.foreign_key !== undefined &&
      column.foreign_key.column === "id" &&
      keyed.has(column.foreign_key.table) &&
      OWNER_NAMES.includes(column.name),
  );
  if (viaProfile !== undefined) {
    return viaProfile.name;
  }
  const fromPolicy = policyOwner(table);
  if (fromPolicy !== undefined) {
    return fromPolicy;
  }
  const named = OWNER_NAMES.map((name) =>
    table.columns.find((column) => column.name === name && UUID_TYPES.has(column.data_type)),
  ).find((column) => column !== undefined);
  return named?.name;
}

/**
 * The column a policy compares with the signed-in user's id, as in
 * `auth.uid() = coach_id` or `(SELECT auth.uid()) = coach_id`: the table's own
 * statement of who owns a row, whatever the column is called.
 */
export function policyOwner(table: TableModel): string | undefined {
  const names = new Set(table.columns.map((column) => column.name));
  const uid = String.raw`\(?\s*(?:select\s+)?auth\.uid\(\)(?:\s+as\s+uid)?\s*\)?`;
  const column = String.raw`"?([a-z_][a-z0-9_]*)"?`;
  const patterns = [
    new RegExp(`${uid}\\s*=\\s*${column}`, "gi"),
    new RegExp(`${column}\\s*=\\s*${uid}`, "gi"),
  ];
  const counts = new Map<string, number>();
  for (const policy of table.policies) {
    for (const text of [policy.using, policy.with_check]) {
      if (text === undefined) {
        continue;
      }
      for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) {
          const name = match[1]?.toLowerCase();
          if (name !== undefined && names.has(name) && name !== "uid") {
            counts.set(name, (counts.get(name) ?? 0) + 1);
          }
        }
      }
    }
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
}

/** The app's own function in a policy, when its name is about who is asking: is_team_member(...), current_org_id(). */
const ABOUT_THE_CALLER =
  /\b(?!auth\b)[a-z0-9_]*(?:user|member|team|org|tenant|compan|workspace|role|admin|owner|belong|access|permission|current|my_)[a-z0-9_]*\s*\(/i;

// Names people give to the table with one row for each team.
const TEAMS =
  /^(?:.*_)?(?:organi[sz]ations?|orgs?|teams?|compan(?:y|ies)|workspaces?|tenants?|agenc(?:y|ies)|business(?:es)?|households?|famil(?:y|ies)|schools?|clinics?|practices?|clubs?|stores?|shops?|restaurants?)$/i;
const MEMBERS = /member|(?:^|_)(?:users?|staff|employees?|people|roles?|seats?|collaborators?)$/i;

interface Team {
  teams: string;
  members: string;
}

/**
 * The app's teams: a table that lists members, or the users' own profile
 * table, with a foreign key to a table whose name says it is a team. Only names
 * people use for this count, because plenty of tables tie a user to something
 * else, such as a comment to a post.
 */
export function findTeam(model: AppModel): Team | undefined {
  const found = model.tables.flatMap((members) => {
    const user = memberColumn(members, model);
    if (members.schema !== "public" || user === undefined) {
      return [];
    }
    return members.columns.flatMap((column) => {
      const teams = column.foreign_key?.table;
      const name = teams?.split(".")[1] ?? "";
      const lists = MEMBERS.test(members.name);
      if (teams === undefined || column.name === user || pointsAtUser(column, model) || !TEAMS.test(name)) {
        return [];
      }
      return lists || isUserTable(members) ? [{ teams, members: qualified(members), lists }] : [];
    });
  });
  // A table made to list members says more than a team on the profile, which may only be the one they have open.
  const best = found.find((team) => team.lists) ?? found[0];
  return best === undefined ? undefined : { teams: best.teams, members: best.members };
}

/** The column that ties a table's rows to a team by the shortest way, if one does. */
function teamColumn(table: TableModel, model: AppModel, team: Team): string | undefined {
  if (qualified(table) === team.teams) {
    return table.columns.find((column) => column.is_primary_key === true)?.name;
  }
  return table.columns
    .filter((column) => !pointsAtUser(column, model))
    .flatMap((column) => {
      const steps = stepsTo(model, table, column.name, team.teams);
      return steps === undefined ? [] : [{ name: column.name, steps }];
    })
    .sort((left, right) => left.steps - right.steps)[0]?.name;
}

/** True when the table's policies only mention the user, so its rows are one person's even inside a team. */
function isPersonal(table: TableModel, column: string, team: Team): boolean {
  const text = table.policies.map((policy) => `${policy.using ?? ""} ${policy.with_check ?? ""}`).join(" ");
  const aboutTeams = ABOUT_THE_CALLER.test(text) || text.includes(column) || text.includes(team.members.split(".")[1] ?? "");
  return policyOwner(table) !== undefined && !aboutTeams;
}

/** "public.companies" as "company". */
function oneTeam(team: Team): string {
  const name = words(team.teams.split(".")[1] ?? "team");
  return name.replace(/ies$/, "y").replace(/sses$/, "ss").replace(/([^s])s$/, "$1");
}

function teamRule(table: TableModel, column: string, team: Team, model: AppModel): Rule {
  // Rows with a team on them are only taken as shared when anybody at all may
  // read them. "Anyone signed in" lets in every other customer, which is the
  // usual mistake. A team anybody can look up may be one anybody can join.
  const shared = readScope(table) === "everyone";
  const teams = findModelTable(model, team.teams);
  const open = teams !== undefined && readScope(teams) === "everyone";
  const name = qualified(table);
  const one = oneTeam(team);
  const label = words(table.name);
  const isMembers = name === team.members;
  const isTeams = name === team.teams;
  // Deleting a team would take every row in it along, and the rest of the run needs them.
  const operations: Operation[] = isTeams ? ["update"] : isMembers && open ? ["delete", "update"] : ["delete", "insert", "update"];
  if (!shared) {
    operations.push("select");
  }
  return {
    id: `${table.name}-team-only`,
    type: "team_isolation",
    table: name,
    team: column,
    members: team.members,
    operations: [...operations].sort() as [Operation, ...Operation[]],
    plain: isTeams
      ? `People in one ${one} can't ${shared ? "change" : "see or change"} another ${one}'s details.`
      : isMembers && !isUserTable(table) && !shared && !open
        ? `Nobody can add themselves to ${/^[aeiou]/.test(one) ? "an" : "a"} ${one}, or see or change who is in one that isn't theirs.`
        : `People in one ${one} can't ${shared ? "change" : "see or change"} another ${one}'s ${label}.`,
  };
}

const SIGNED_IN_ONLY = new Set([
  "auth.role='authenticated'",
  "auth.role='authenticated'::text",
  "auth.uidisnotnull",
  "selectauth.uidisnotnull",
  "selectauth.uidasuidisnotnull",
  "selectauth.roleas_role='authenticated'",
]);

/**
 * Who the table's own policies say may read rows that aren't theirs:
 * "everyone" when a read policy is `true`, or a condition that doesn't depend
 * on who is asking, for anonymous visitors too; "signed_in" when any signed-in
 * user may; and "owner" otherwise. A deliberately shared table only
 * gets the checks its policies don't already rule out.
 */
export function readScope(table: TableModel): "everyone" | "signed_in" | "owner" {
  let scope: "everyone" | "signed_in" | "owner" = "owner";
  for (const policy of table.policies) {
    if (policy.command !== "SELECT" && policy.command !== "ALL") {
      continue;
    }
    const using = (policy.using ?? "").replace(/[()\s]/g, "").toLowerCase();
    const roles = policy.roles ?? [];
    const anonymous = roles.length === 0 || roles.includes("public") || roles.includes("anon");
    // A condition that doesn't involve who is asking (is_public = true,
    // status = 'published') shares the rows it matches on purpose. The draft
    // leaves those reads alone rather than call intended sharing a failure.
    const aboutTheCaller =
      /auth\.|current_user|session_user|has_role|is_admin|is_member|request\.jwt/.test(using) ||
      ABOUT_THE_CALLER.test(policy.using ?? "");
    if (using === "true" || (using.length > 0 && !aboutTheCaller)) {
      if (anonymous) {
        return "everyone";
      }
      scope = "signed_in";
    } else if (SIGNED_IN_ONLY.has(using)) {
      scope = "signed_in";
    }
  }
  return scope;
}

export function draftRulesFromSchema(model: AppModel): Rule[] {
  const keyed = userKeyedTables(model);
  const rules: Rule[] = [];
  const team = findTeam(model);

  for (const table of model.tables) {
    if (table.schema !== "public") {
      continue;
    }
    const owner = ownerColumn(table, keyed);
    const byTeam = team === undefined ? undefined : teamColumn(table, model, team);
    if (owner === undefined && byTeam === undefined) {
      continue;
    }
    const name = qualified(table);
    const label = words(table.name);
    const scope = readScope(table);
    const shared = scope !== "owner";

    // Rows that teammates share are tested one team against another. The table
    // that lists members always is: it decides who gets in.
    const closed = table.rls_enabled && table.policies.length === 0;
    const forTeam =
      team !== undefined &&
      byTeam !== undefined &&
      !closed &&
      (name === team.members || !isPersonal(table, byTeam, team));
    const operations: Operation[] = shared ? ["delete", "update"] : ["delete", "select", "update"];
    if (forTeam) {
      rules.push(teamRule(table, byTeam, team, model));
    } else if (owner !== undefined) {
      rules.push({
        id: `${table.name}-owner-only`,
        type: "isolation",
        table: name,
        owner,
        operations: operations as [Operation, ...Operation[]],
        plain: shared
          ? `Users can't change or delete other users' ${label} rows.`
          : `Each user can only see and change their own ${label} rows.`,
      });
    }

    if (scope !== "everyone") {
      rules.push({
        id: `${table.name}-not-public`,
        type: "private",
        tables: [name],
        plain: `Visitors who aren't signed in can't read ${label}.`,
      });
    }

    // Scalar columns only: a jsonb "plan" is a meal plan, not a price plan.
    const locked = table.columns
      .filter(
        (column) =>
          PROTECTED.has(column.name) &&
          column.name !== owner &&
          !/^json|\[\]$|^array$/i.test(column.data_type),
      )
      .map((column) => column.name);
    if (locked.length > 0 && owner !== undefined) {
      rules.push({
        id: `${table.name}-protected-columns`,
        type: "protected_columns",
        table: name,
        owner,
        columns: [...locked].sort() as [string, ...string[]],
        plain: `Users can't change their own ${locked.map(words).join(" or ")} in ${label}.`,
      });
    }
  }

  for (const bucket of model.storage_buckets) {
    if (bucket.public) {
      continue;
    }
    rules.push({
      id: `${bucket.name}-bucket-private`,
      type: "storage_private",
      bucket: bucket.name,
      owner_path: "{uid}/*",
      plain: `Files in the ${words(bucket.name)} bucket are private to the user who uploaded them.`,
    });
  }

  return rules;
}

export const SCHEMA_DRAFT_NOTE =
  "No AI model was used, so these rules come from the database schema alone: tables with a " +
  "column that holds the signed-in user's id or their team, columns such as role or plan on those rows, and " +
  "private storage buckets. Read each rule and change any that don't match what the app is for. " +
  "With an AI key, init also drafts rules for API routes and shared tables.";

// Routes that need a check whatever the app is for. init adds a rule for
// each kind it finds, so the owner gets these without asking.

export const WEBHOOK_PATH = /(?:^|\/)(?:webhooks?|hooks?)(?:\/|$)|webhook/i;
const DEBUG_SEGMENT =
  /^(?:_?_?debug|test|tests|testing|seed|seeding|reset|dev|playground|sandbox|_internal|internal-test)$/i;

/** POST routes whose path says they take webhooks, as "POST /path". */
export function webhookRoutes(model: AppModel): string[] {
  return model.api_routes
    .filter((route) => WEBHOOK_PATH.test(route.path))
    .filter((route) => route.methods.length === 0 || route.methods.includes("POST"))
    .map((route) => `POST ${route.path}`)
    .sort();
}

/** Routes with a debug, test or seed segment in their path, as "METHOD /path". */
export function debugRoutes(model: AppModel): string[] {
  return model.api_routes
    .filter((route) => route.path.split("/").some((segment) => DEBUG_SEGMENT.test(segment)))
    .filter((route) => !WEBHOOK_PATH.test(route.path))
    .map((route) => {
      const method = route.methods.includes("GET") ? "GET" : (route.methods[0] ?? "GET");
      return `${method} ${route.path}`;
    })
    .sort();
}
