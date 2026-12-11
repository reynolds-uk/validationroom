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
}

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

export const supabaseAnonPlugin: ProbePlugin = {
  id: "vr/supabase-anon",
  version: "0.1.0",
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
      cases.push({
        id: `private:${name}`,
        rule: rule.id,
        persona: "anon",
        description: `anon tries to read a seeded row from ${name}`,
        params: { table: planTable(name, model) } satisfies PrivateParams,
      });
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

    const readerPersona = reader(context);
    if (readerPersona === undefined) {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        "No authenticated persona is available to find a seeded row.",
      );
    }

    const seeded = await readerPersona.rest(table.name, { query: "select=*&limit=50" });
    if (seeded.status >= 300) {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        `Reading seeded rows returned HTTP ${seeded.status}.`,
      );
    }

    const rows = Array.isArray(seeded.body) ? seeded.body.filter(isRecord) : [];
    const row = rows.find((candidate) => markerInRow(candidate));
    if (row === undefined) {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        "No seeded row was found to target.",
      );
    }

    const id = row[table.primaryKey];
    if (typeof id !== "string" && typeof id !== "number") {
      return failedObservation(
        probeCase,
        "select",
        `GET /rest/v1/${table.name}`,
        `The seeded row has no "${table.primaryKey}" value.`,
      );
    }

    const filter = `${encodeURIComponent(table.primaryKey)}=eq.${encodeURIComponent(String(id))}`;
    const response = await context.anon.rest(table.name, {
      query: `select=*&${filter}`,
    });

    return makeObservation({
      probeCase,
      operation: "select",
      request: `GET /rest/v1/${table.name}?${table.primaryKey}=eq.<seeded>`,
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
        detail: `The anon key read a seeded row (${leaked.request}, HTTP ${leaked.status ?? "no response"}).`,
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
