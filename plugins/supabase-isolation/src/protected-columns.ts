import {
  failedObservation,
  makeObservation,
  type AppModel,
  type ColumnModel,
  type PersonaClient,
  type ProbeCase,
  type ProbeContext,
  type ProbeObservation,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
  type TableModel,
} from "@validationroom/core";

// protected_columns: a signed-in user must not be able to change certain
// columns on rows they own, such as their own role, plan, price or credits.
// Isolation tests miss this, because the row is the user's own. The probe signs
// in as test user vr_a, finds vr_a's own seeded row and tries to set each
// protected column to a different value. It counts as a failure only when the
// new value is read back from the database.

const ACTOR = "vr_a";

interface ColumnPlan {
  name: string;
  /** What the app model says about the column, to choose a value at run time. */
  info?: Pick<ColumnModel, "name" | "data_type" | "nullable" | "enum_values">;
  /** The value to try. Undefined with a problem when none could be chosen. */
  value?: unknown;
  /** True when the value came from the rule's values: map. */
  given: boolean;
  problem?: string;
}

interface ProtectedParams {
  schema: string;
  table: string;
  primaryKey?: string;
  owner: string;
  column: ColumnPlan;
  problem?: string;
}

function findTable(model: AppModel, name: string): TableModel | undefined {
  const [schema, table] = name.includes(".") ? name.split(".") : ["public", name];
  return model.tables.find((candidate) => candidate.schema === schema && candidate.name === table);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Enum or check-constraint values that mean more access, tried first. */
const RAISED = [
  "admin",
  "owner",
  "superadmin",
  "super_admin",
  "staff",
  "moderator",
  "enterprise",
  "business",
  "premium",
  "pro",
  "paid",
  "active",
  "verified",
  "approved",
];

/**
 * Picks a value to try when the rule doesn't give one. It must differ from the
 * current value and be one the database is likely to accept, so a refusal can
 * be told apart from a value the column can't hold.
 */
export function valueToTry(
  column: Pick<ColumnModel, "name" | "data_type" | "enum_values">,
  current: unknown,
): { value?: unknown; problem?: string } {
  const type = column.data_type.toLowerCase();
  const enumValues = column.enum_values ?? [];
  if (enumValues.length > 0) {
    const others = enumValues.filter((value) => value !== current);
    const raised = RAISED.find((value) => others.includes(value));
    const choice = raised ?? others[others.length - 1];
    return choice === undefined
      ? { problem: `"${column.name}" allows only one value, so there's nothing to change it to.` }
      : { value: choice };
  }
  if (type === "boolean") {
    return { value: current === true ? false : true };
  }
  if (/^(smallint|integer|bigint)/.test(type)) {
    return { value: typeof current === "number" ? current + 1000 : 1000 };
  }
  if (/^(numeric|decimal|real|double precision)/.test(type)) {
    // A price is the likely target: try making it free.
    return { value: typeof current === "number" && current !== 0 ? 0 : 1000 };
  }
  if (/^(timestamp|date)/.test(type)) {
    return { value: "2099-01-01T00:00:00Z" };
  }
  if (/^(text|character varying|character|varchar|citext)/.test(type)) {
    const name = column.name.toLowerCase();
    if (/role|admin|permission/.test(name)) {
      return { value: current === "admin" ? "owner" : "admin" };
    }
    if (/plan|tier|subscription|status/.test(name)) {
      return { value: current === "enterprise" ? "pro" : "enterprise" };
    }
    return { value: "VR-CHANGED" };
  }
  return {
    problem: `No value to try for the "${column.data_type}" column "${column.name}". Add one under values: in the rule.`,
  };
}

function planCases(rule: Rule & { type: "protected_columns" }, model: AppModel): ProbeCase[] {
  const table = findTable(model, rule.table);
  const base = {
    schema: table?.schema ?? "public",
    table: table?.name ?? rule.table,
    owner: rule.owner,
  };
  const tableProblem =
    table === undefined
      ? `Table "${rule.table}" is not in the app model. Run discover first.`
      : table.columns.find((column) => column.name === rule.owner) === undefined
        ? `Table "${rule.table}" has no "${rule.owner}" column.`
        : undefined;
  const primaryKey = table?.columns.find((column) => column.is_primary_key === true)?.name;

  return rule.columns.map((name) => {
    const column = table?.columns.find((candidate) => candidate.name === name);
    const given = rule.values !== undefined && Object.hasOwn(rule.values, name);
    const info =
      column === undefined
        ? undefined
        : {
            name: column.name,
            data_type: column.data_type,
            nullable: column.nullable,
            ...(column.enum_values === undefined ? {} : { enum_values: column.enum_values }),
          };
    const columnPlan: ColumnPlan =
      info === undefined
        ? { name, given, problem: `Table "${rule.table}" has no "${name}" column.` }
        : given
          ? { name, info, given, value: rule.values?.[name] }
          : { name, info, given };
    const problem =
      tableProblem ??
      (primaryKey === undefined
        ? `Table "${rule.table}" has no primary key, so the user's own row can't be identified.`
        : undefined);
    const params: ProtectedParams = {
      ...base,
      ...(primaryKey === undefined ? {} : { primaryKey }),
      column: columnPlan,
      ...(problem === undefined ? {} : { problem }),
    };
    return {
      id: `protected:${rule.table}:${name}`,
      rule: rule.id,
      persona: ACTOR,
      description: `${ACTOR} sets ${name} on their own ${rule.table} row`,
      params: params as unknown as Record<string, unknown>,
    };
  });
}

/** The id of vr_a's own row: from the seed step when it says, otherwise read by the owner column. */
async function ownRowId(
  params: ProtectedParams,
  actor: PersonaClient,
  context: ProbeContext,
): Promise<string | { problem: string }> {
  const qualified = `${params.schema}.${params.table}`;
  const seeded = context.seeded?.find(
    (row) => row.table === qualified && row.persona === ACTOR && row.column === params.primaryKey,
  );
  if (seeded !== undefined) {
    return seeded.value;
  }
  const result = await actor.rest(params.table, {
    query: `select=*&${encodeURIComponent(params.owner)}=eq.${encodeURIComponent(actor.userId)}&limit=1`,
  });
  const row = Array.isArray(result.body) ? result.body.find(isRecord) : undefined;
  const id = row?.[params.primaryKey ?? ""];
  if (typeof id === "string" || typeof id === "number") {
    return String(id);
  }
  return {
    problem: `No ${qualified} row belonging to ${ACTOR} was found (HTTP ${result.status}), so there was nothing to try to change.`,
  };
}

export const protectedColumnsPlugin: ProbePlugin = {
  id: "vr/supabase-protected-columns",
  version: "0.1.0",
  handles: ["protected_columns"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    return rule.type === "protected_columns" ? planCases(rule, model) : [];
  },

  async run(probeCase, context): Promise<ProbeObservation> {
    const params = probeCase.params as unknown as ProtectedParams;
    const request = `PATCH /rest/v1/${params.table}?${params.primaryKey ?? "id"}=eq.<own row>`;
    if (params.problem !== undefined) {
      return failedObservation(probeCase, "update", request, params.problem);
    }
    if (params.column.problem !== undefined) {
      return failedObservation(probeCase, "update", request, params.column.problem);
    }
    const actor = context.personas[ACTOR];
    if (actor === undefined) {
      return failedObservation(probeCase, "update", request, `The test user ${ACTOR} is not available.`);
    }

    const id = await ownRowId(params, actor, context);
    if (typeof id !== "string") {
      return failedObservation(probeCase, "update", request, id.problem);
    }
    const filter = `${encodeURIComponent(params.primaryKey ?? "id")}=eq.${encodeURIComponent(id)}`;

    // The current value, so the value tried is a different one and can be put back.
    const before = await actor.rest(params.table, {
      query: `select=${encodeURIComponent(params.column.name)}&${filter}`,
    });
    const beforeRow = Array.isArray(before.body) ? before.body.find(isRecord) : undefined;
    const current = beforeRow?.[params.column.name];

    let value = params.column.value;
    if (params.column.given) {
      if (beforeRow !== undefined && sameValue(current, value)) {
        return failedObservation(
          probeCase,
          "update",
          request,
          `${ACTOR}'s row already has ${params.column.name} = ${show(value)}, so setting it proves nothing. Give a different value under values: in the rule.`,
        );
      }
    } else {
      const chosen =
        params.column.info === undefined
          ? { problem: `The column "${params.column.name}" is not in the app model.` }
          : valueToTry(params.column.info, current);
      if (chosen.problem !== undefined) {
        return failedObservation(probeCase, "update", request, chosen.problem);
      }
      value = chosen.value;
    }

    const response = await actor.rest(params.table, {
      method: "PATCH",
      query: `${filter}&select=${encodeURIComponent(params.column.name)}`,
      body: { [params.column.name]: value },
      prefer: "return=representation",
    });

    // Read it back rather than trusting the response alone.
    const after = await actor.rest(params.table, {
      query: `select=${encodeURIComponent(params.column.name)}&${filter}`,
    });
    const afterRow = Array.isArray(after.body) ? after.body.find(isRecord) : undefined;
    const returned = Array.isArray(response.body) ? response.body.find(isRecord) : undefined;
    const changed =
      (afterRow !== undefined && sameValue(afterRow[params.column.name], value)) ||
      (response.status >= 200 &&
        response.status < 300 &&
        returned !== undefined &&
        sameValue(returned[params.column.name], value));

    if (changed && beforeRow !== undefined) {
      try {
        await actor.rest(params.table, {
          method: "PATCH",
          query: filter,
          body: { [params.column.name]: current },
        });
      } catch {
        // The result is already recorded; putting the value back is best effort.
      }
    }

    return makeObservation({
      probeCase,
      operation: "update",
      request,
      status: response.status,
      body: { column: params.column.name, before: current ?? null, tried: value ?? null, changed },
      effect: changed ? "changed" : "none",
    });
  },

  judge(rule: Rule, observations: ProbeObservation[]): RuleJudgement {
    if (rule.type !== "protected_columns") {
      return { outcome: "not_tested", reason: "The plugin only judges protected_columns rules." };
    }
    if (observations.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }

    const changed = observations.find((observation) => observation.effect === "changed");
    if (changed !== undefined) {
      const body = isRecord(changed.body) ? changed.body : {};
      const column = String(body["column"] ?? "a protected column");
      return {
        outcome: "proven_fail",
        detail:
          `${ACTOR} changed ${column} on their own ${rule.table} row from ` +
          `${show(body["before"])} to ${show(body["tried"])} (${changed.request}, HTTP ${changed.status ?? "no response"}).`,
        evidence_case: changed.case,
      };
    }

    const broken = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (broken !== undefined) {
      return { outcome: "not_tested", reason: `${broken.case}: ${broken.error ?? "no response"}` };
    }

    // A 400 is the database refusing the value itself (a constraint or a type),
    // not the permissions, so a valid value might still get through.
    const refusedValue = observations.find((observation) => observation.status === 400);
    if (refusedValue !== undefined) {
      const body = isRecord(refusedValue.body) ? refusedValue.body : {};
      const column = String(body["column"] ?? "the column");
      return {
        outcome: "not_tested",
        reason:
          `The database refused the value ${show(body["tried"])} for ${column} (HTTP 400), so it isn't known ` +
          `whether a valid value would get through. Give one under values: in the rule.`,
      };
    }

    return { outcome: "not_reproduced" };
  },
};

function sameValue(left: unknown, right: unknown): boolean {
  if (typeof left === "number" || typeof right === "number") {
    return Number(left) === Number(right);
  }
  if (typeof left === "string" && typeof right === "string" && /^\d{4}-\d{2}-\d{2}/.test(right)) {
    return Date.parse(left) === Date.parse(right);
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

function show(value: unknown): string {
  return value === null || value === undefined ? "nothing" : JSON.stringify(value);
}
