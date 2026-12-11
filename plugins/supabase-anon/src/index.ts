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
}

interface PrivateParams {
  table: TablePlan;
  /** The persona that tries to read: "anon", or a signed-in test user for signed_in rules. */
  as: string;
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
  version: "0.2.0",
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

    return { outcome: "not_reproduced" };
  },
};

export default supabaseAnonPlugin;
