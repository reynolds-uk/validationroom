import {
  SEED_PERSONA_NAMES,
  failedObservation,
  makeObservation,
  type AppModel,
  type PersonaClient,
  type ProbeCase,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
  type TableModel,
} from "@validationroom/core";

interface TablePlan {
  schema: string;
  name: string;
  primaryKey?: string;
  problem?: string;
  /** Set when the rule names a view: whose rights it runs with. */
  view?: "owner" | "caller";
}

interface PrivateParams {
  table: TablePlan;
  /** The persona that tries to read: "anon", or a signed-in test user for signed_in rules. */
  as: string;
}

/** Starts the case id of a read aimed at a view: `private-view:<owner|caller>:<view>:<persona>`. */
const VIEW_CASE = "private-view:";

function viewOf(caseId: string): string {
  return caseId.slice(VIEW_CASE.length).split(":")[1] ?? caseId;
}

/** Signed-in test users who try to read when a rule sets signed_in. */
const SIGNED_IN_READERS = [SEED_PERSONA_NAMES[0], SEED_PERSONA_NAMES[1]];

function findTable(model: AppModel, name: string): TableModel | undefined {
  const [schema, table] = name.includes(".") ? name.split(".") : ["public", name];
  return model.tables.find((candidate) => candidate.schema === schema && candidate.name === table);
}

function planTable(name: string, model: AppModel): TablePlan {
  const table = findTable(model, name);
  if (table === undefined) {
    const [schema, viewName] = name.includes(".") ? name.split(".") : ["public", name];
    const view = (model.views ?? []).find(
      (candidate) => candidate.schema === schema && candidate.name === viewName,
    );
    if (view !== undefined) {
      return { schema: view.schema, name: view.name, view: view.security_invoker ? "caller" : "owner" };
    }
    return {
      schema: "public",
      name,
      problem: `Table "${name}" is not in the app model. Run discover first.`,
    };
  }

  const primaryKey = table.columns.find((column) => column.is_primary_key === true);
  if (primaryKey === undefined) {
    return {
      schema: table.schema,
      name: table.name,
      problem: `Table "${table.schema}.${table.name}" has no primary key, so a seeded row cannot be identified.`,
    };
  }

  return { schema: table.schema, name: table.name, primaryKey: primaryKey.name };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function markerInRow(row: Record<string, unknown>): boolean {
  return Object.values(row).some(
    (value) => typeof value === "string" && /\bVR-[A-Za-z0-9_-]+/.test(value),
  );
}

function reader(context: Parameters<ProbePlugin["run"]>[1]): PersonaClient | undefined {
  for (const name of SEED_PERSONA_NAMES) {
    const persona = context.personas[name];
    if (persona !== undefined) {
      return persona;
    }
  }
  return Object.values(context.personas)[0];
}

/**
 * The ids of the rows the seed step created in this table. They come from the
 * run itself when it passes them; otherwise a signed-in test user reads them,
 * which only works when the app lets signed-in users read the table.
 */
async function seededIds(
  table: TablePlan,
  context: Parameters<ProbePlugin["run"]>[1],
): Promise<string[] | string> {
  const qualifiedName = `${table.schema}.${table.name}`;
  if (context.seeded !== undefined) {
    const ids = context.seeded
      .filter((row) => row.table === qualifiedName && row.column === table.primaryKey)
      .map((row) => row.value);
    return ids.length > 0 ? ids : `No rows were seeded in ${qualifiedName}.`;
  }

  const readerPersona = reader(context);
  if (readerPersona === undefined) {
    return "No authenticated persona is available to find a seeded row.";
  }
  const seeded = await readerPersona.rest(table.name, { query: "select=*&limit=50" });
  if (seeded.status >= 300) {
    return `Reading seeded rows returned HTTP ${seeded.status}.`;
  }
  const rows = Array.isArray(seeded.body) ? seeded.body.filter(isRecord) : [];
  const ids = rows
    .filter((candidate) => markerInRow(candidate))
    .map((row) => row[table.primaryKey ?? ""])
    .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
    .map(String);
  return ids.length > 0 ? ids : "No seeded row was found to target.";
}

export const supabaseAnonPlugin: ProbePlugin = {
  id: "vr/supabase-anon",
  // 0.2.0: signed_in rules, and reads aimed at the rows the run seeded.
  // 0.3.0: a private rule can name a view.
  version: "0.3.0",
  handles: ["private"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    if (rule.type !== "private") {
      return [];
    }

    const seen = new Set<string>();
    const cases: ProbeCase[] = [];
    for (const name of rule.tables) {
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const table = planTable(name, model);
      if (table.view !== undefined) {
        // The case id says whose rights the view runs with, because judge()
        // sees observations, not the app model.
        const readers = rule.signed_in === true ? ["anon", ...SIGNED_IN_READERS] : ["anon"];
        for (const persona of readers) {
          cases.push({
            id: `${VIEW_CASE}${table.view}:${name}:${persona}`,
            rule: rule.id,
            persona,
            description: `${persona} tries to read the view ${name}`,
            params: { table, as: persona } satisfies PrivateParams,
          });
        }
        continue;
      }
      cases.push({
        id: `private:${name}`,
        rule: rule.id,
        persona: "anon",
        description: `anon tries to read a seeded row from ${name}`,
        params: { table, as: "anon" } satisfies PrivateParams,
      });
      if (rule.signed_in === true) {
        for (const persona of SIGNED_IN_READERS) {
          cases.push({
            id: `private:${name}:${persona}`,
            rule: rule.id,
            persona,
            description: `${persona}, a signed-in test user, tries to read seeded rows from ${name}`,
            params: { table, as: persona } satisfies PrivateParams,
          });
        }
      }
    }
    return cases;
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as PrivateParams;
    const table = params.table;

    if (table.view !== undefined) {
      const viewer = params.as === "anon" ? context.anon : context.personas[params.as];
      const request = `GET /rest/v1/${table.name}?select=*&limit=1`;
      if (viewer === undefined) {
        return failedObservation(probeCase, "select", request, `The test user "${params.as}" is not available.`);
      }
      const answer = await viewer.rest(table.name, { query: "select=*&limit=1" });
      // A view's rows can't be tied to the run's test rows, so nothing in them
      // is kept: only whether a row came back.
      const rows = Array.isArray(answer.body) ? answer.body.length : 0;
      return makeObservation({
        probeCase,
        operation: "select",
        request,
        status: answer.status,
        body: answer.status < 300 ? Array.from({ length: rows }, () => ({})) : undefined,
      });
    }

    if (table.problem !== undefined || table.primaryKey === undefined) {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        table.problem ?? "No primary key.",
      );
    }

    const ids = await seededIds(table, context);
    if (typeof ids === "string") {
      return failedObservation(probeCase, "select", `GET /rest/v1/${table.name}`, ids);
    }

    const who = params.as === "anon" ? context.anon : context.personas[params.as];
    if (who === undefined) {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        `The test user "${params.as}" is not available.`,
      );
    }

    const list = ids.map((id) => encodeURIComponent(id)).join(",");
    const filter = `${encodeURIComponent(table.primaryKey)}=in.(${list})`;
    const response = await who.rest(table.name, { query: `select=*&${filter}` });

    return makeObservation({
      probeCase,
      operation: "select",
      request: `GET /rest/v1/${table.name}?${table.primaryKey}=in.(<seeded>)`,
      status: response.status,
      body: response.body,
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "private") {
      return { outcome: "not_tested", reason: "The plugin only judges private rules." };
    }

    const leaked = observations.find(
      (observation) =>
        observation.error === undefined &&
        observation.status !== null &&
        observation.status < 300 &&
        observation.count > 0,
    );
    if (leaked !== undefined && leaked.case.startsWith(VIEW_CASE)) {
      const who = leaked.persona === "anon" ? "The anon key" : `A signed-in test user (${leaked.persona})`;
      // Other views that answered the same way but showed nothing for the
      // test data are just as open, and shouldn't read as if they held.
      const alsoOpen = [
        ...new Set(
          observations
            .filter(
              (observation) =>
                observation.case.startsWith(`${VIEW_CASE}owner:`) &&
                observation.status !== null &&
                observation.status < 300 &&
                observation.count === 0 &&
                viewOf(observation.case) !== viewOf(leaked.case),
            )
            .map((observation) => viewOf(observation.case)),
        ),
      ];
      const others =
        alsoOpen.length === 0
          ? ""
          : ` ${alsoOpen.join(" and ")} ${alsoOpen.length === 1 ? "is" : "are"} open in the same way: ` +
            `${alsoOpen.length === 1 ? "it" : "they"} answered too, and only showed no rows because the test data ` +
            "didn't reach what the view shows.";
      return {
        outcome: "proven_fail",
        detail: `${who} read a row from the view ${viewOf(leaked.case)} (${leaked.request}, HTTP ${leaked.status ?? "no response"}).${others}`,
        evidence_case: leaked.case,
      };
    }
    if (leaked !== undefined) {
      return {
        outcome: "proven_fail",
        detail:
          leaked.persona === "anon"
            ? `The anon key read ${leaked.count} seeded row(s) (${leaked.request}, HTTP ${leaked.status ?? "no response"}).`
            : `A signed-in test user (${leaked.persona}) read ${leaked.count} seeded row(s) (${leaked.request}, HTTP ${leaked.status ?? "no response"}).`,
        evidence_case: leaked.case,
      };
    }

    const skipped = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (skipped !== undefined) {
      return {
        outcome: "not_tested",
        reason: `${skipped.case}: ${skipped.error ?? "no response"}`,
      };
    }

    if (observations.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }

    // A view that runs with its owner's rights answered, but showed no row for
    // the test data (a view that only shows totals above a threshold, say).
    // The tables' row rules don't apply to it, so this run can't say it holds.
    const open = observations.find(
      (observation) =>
        observation.case.startsWith(`${VIEW_CASE}owner:`) &&
        observation.status !== null &&
        observation.status < 300,
    );
    if (open !== undefined) {
      return {
        outcome: "not_tested",
        reason:
          `the view ${viewOf(open.case)} answered ${open.persona} (HTTP ${open.status ?? ""}) with no rows for the test data. ` +
          "It runs with its owner's rights, so the tables' row rules don't apply to it and it would show real rows. " +
          "Set security_invoker = true on the view, or revoke select on it from anon and authenticated",
      };
    }

    return { outcome: "not_reproduced" };
  },
};

export default supabaseAnonPlugin;
