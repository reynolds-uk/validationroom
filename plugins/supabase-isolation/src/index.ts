import { randomUUID } from "node:crypto";
import {
  SEED_PERSONA_NAMES,
  failedObservation,
  makeObservation,
  type AppModel,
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
  type TableModel,
} from "@validationroom/core";

const USER_PLACEHOLDER = "__vr_user__";

interface TablePlan {
  schema: string;
  name: string;
  owner?: string;
  primaryKey?: string;
  insertTemplate?: Record<string, unknown>;
  insertProblem?: string;
  writableColumn?: string;
  writableValue?: unknown;
  /** Another value for the writable column, used when the row already holds writableValue. */
  writableAlternative?: unknown;
  /** True when the writable column holds a date or time, compared as instants. */
  writableIsTime?: boolean;
  updateProblem?: string;
  problem?: string;
}

interface IsolationParams {
  kind: "isolation" | "role_access";
  table: TablePlan;
  actor: string;
  target: string;
  operation: Operation;
}

function qualified(table: TableModel): string {
  return `${table.schema}.${table.name}`;
}

function findTable(model: AppModel, name: string): TableModel | undefined {
  const [schema, table] = name.includes(".") ? name.split(".") : ["public", name];
  return model.tables.find((candidate) => candidate.schema === schema && candidate.name === table);
}

function isUserReference(column: ColumnModel, model: AppModel): boolean {
  const foreign = column.foreign_key;
  if (foreign === undefined) {
    return false;
  }
  if (foreign.table === "auth.users") {
    return true;
  }

  const target = findTable(model, foreign.table);
  const referenced = target?.columns.find((candidate) => candidate.name === foreign.column);
  return referenced?.foreign_key?.table === "auth.users";
}

/** Columns that link a row to an auth user, directly or through a profile table. */
function ownerColumns(table: TableModel, model: AppModel): ColumnModel[] {
  return table.columns.filter((column) => isUserReference(column, model));
}

function isTextType(type: string): boolean {
  return /^(text|character varying|character|varchar|citext)\b/.test(type.toLowerCase());
}

function isNumericType(type: string): boolean {
  return /^(smallint|integer|bigint|numeric|decimal|real|double precision)/.test(
    type.toLowerCase(),
  );
}

export function isTimeType(type: string): boolean {
  return /^(timestamp|date|time)\b/.test(type.toLowerCase());
}

export function scalarFor(column: ColumnModel): { value?: unknown; problem?: string } {
  const type = column.data_type.toLowerCase();

  if (column.enum_values !== undefined && column.enum_values.length > 0) {
    return { value: column.enum_values[0] };
  }
  if (type === "boolean") {
    return { value: true };
  }
  if (type === "uuid") {
    return { value: randomUUID() };
  }
  if (type.endsWith("[]")) {
    return { value: [] };
  }
  if (type === "json" || type === "jsonb") {
    return { value: {} };
  }
  if (isNumericType(type)) {
    return { value: 1 };
  }
  if (isTimeType(type)) {
    return { value: new Date().toISOString() };
  }
  if (isTextType(type)) {
    return { value: column.name.includes("email") ? "vr-probe@example.test" : "VR-PROBE-ROW" };
  }

  return { problem: `Cannot build a value for the "${column.data_type}" column "${column.name}".` };
}

function buildInsertTemplate(
  table: TableModel,
  model: AppModel,
): { template: Record<string, unknown>; problem?: string } {
  const template: Record<string, unknown> = {};

  for (const column of table.columns) {
    if (column.foreign_key !== undefined) {
      if (isUserReference(column, model)) {
        template[column.name] = USER_PLACEHOLDER;
        continue;
      }
      if (column.nullable || column.default !== undefined) {
        continue;
      }
      return {
        template: {},
        problem: `Cannot build an insert row: "${column.name}" points at ${column.foreign_key.table}, which is not tied to the seeded users.`,
      };
    }

    if (column.is_primary_key) {
      if (column.default !== undefined || column.nullable) {
        continue;
      }
      const scalar = scalarFor(column);
      if (scalar.problem !== undefined) {
        return { template: {}, problem: scalar.problem };
      }
      template[column.name] = scalar.value;
      continue;
    }

    if (column.nullable || column.default !== undefined) {
      continue;
    }

    const scalar = scalarFor(column);
    if (scalar.problem !== undefined) {
      return { template: {}, problem: scalar.problem };
    }
    template[column.name] = scalar.value;
  }

  return { template };
}

/** A time of day alone can't take the probe's timestamp, and a sequence or identity default shouldn't be overwritten. */
function changeableWithDefault(column: ColumnModel): boolean {
  const type = column.data_type.toLowerCase();
  const generated = /nextval\(|generated|identity/i.test(column.default ?? "");
  return (
    !generated &&
    !/^time\b/.test(type) &&
    (isTimeType(type) || isTextType(type) || isNumericType(type) || type === "boolean")
  );
}

/** The probe's value for a writable column, and a second one for a row that already holds it. */
function writableValues(column: ColumnModel): {
  value?: unknown;
  alternative?: unknown;
  problem?: string;
} {
  const type = column.data_type.toLowerCase();
  if (column.enum_values !== undefined && column.enum_values.length > 0) {
    const labels = column.enum_values;
    return {
      value: labels[labels.length - 1],
      ...(labels.length > 1 ? { alternative: labels[0] } : {}),
    };
  }
  if (type === "boolean") {
    return { value: true, alternative: false };
  }
  if (isNumericType(type)) {
    return { value: 7, alternative: 8 };
  }
  if (isTimeType(type)) {
    // Midnight UTC, so a date column and a timestamp column store the same instant.
    return { value: "2001-02-03T00:00:00.000Z", alternative: "2002-03-04T00:00:00.000Z" };
  }
  if (isTextType(type)) {
    return { value: "VR-PROBE-ROW", alternative: "VR-PROBE-ROW-2" };
  }
  const scalar = scalarFor(column);
  return scalar.problem === undefined ? { value: scalar.value } : { problem: scalar.problem };
}

export function chooseWritableColumn(
  table: TableModel,
  owner: ColumnModel | undefined,
): { column?: ColumnModel; value?: unknown; alternative?: unknown; problem?: string } {
  const candidates = table.columns.filter(
    (column) =>
      column.is_primary_key !== true &&
      column.foreign_key === undefined &&
      column.name !== owner?.name,
  );
  const withoutDefault = candidates.filter((column) => column.default === undefined);
  // Prefer a column with no default (the app sets it), text first. Failing
  // that, a column the database fills in but that can still be changed, such
  // as updated_at, so tables of only ids and timestamps can be tested too.
  const chosen =
    withoutDefault.find((column) => isTextType(column.data_type)) ??
    withoutDefault.find((column) => writableValues(column).problem === undefined) ??
    candidates.find(
      (column) =>
        column.default !== undefined && isTimeType(column.data_type) && changeableWithDefault(column),
    ) ??
    candidates.find((column) => column.default !== undefined && changeableWithDefault(column)) ??
    withoutDefault[0];
  if (chosen === undefined) {
    return { problem: "The table has no column the probe can change." };
  }

  const values = writableValues(chosen);
  if (values.problem !== undefined) {
    return { problem: values.problem };
  }
  return {
    column: chosen,
    value: values.value,
    ...(values.alternative === undefined ? {} : { alternative: values.alternative }),
  };
}

/**
 * True when a write was refused for what was in it and not for who sent it: a
 * value of the wrong shape, or one that broke a constraint. Postgres checks its
 * access rules before its constraints, so the write had got past them.
 */
export function passedTheRules(response: RestResult): boolean {
  const code = isRecord(response.body) ? response.body["code"] : undefined;
  return response.status >= 400 && typeof code === "string" && /^2[23]/.test(code);
}

/**
 * True when the database stopped the request for want of a right the sender
 * doesn't have, to the table or to a function its policies call. That doesn't
 * depend on the row or the value, and a request it stops changes nothing. A row
 * that breaks a policy is worded in another way and isn't counted here.
 */
function hasNoRight(response: RestResult): boolean {
  const body = isRecord(response.body) ? response.body : {};
  return response.status >= 400 && body["code"] === "42501" && /^permission denied for /i.test(String(body["message"] ?? ""));
}

/**
 * For a row its own user can't read, so a change couldn't be seen afterwards.
 * When signed-in users lack a right the request needs, the database says so,
 * and that is an answer. So is a list of the rows that were touched. Anything
 * else leaves the question open.
 */
async function tryUnreadable(
  probeCase: ProbeCase,
  params: IsolationParams,
  actor: PersonaClient,
  seededId: string | undefined,
  why: string,
): Promise<ProbeObservation> {
  const table = params.table;
  const operation = params.operation;
  const method = operation === "delete" ? "DELETE" : "PATCH";
  const request = `${method} /rest/v1/${table.name}?${table.primaryKey ?? "id"}=eq.<id>`;
  if (seededId === undefined || table.primaryKey === undefined) {
    return failedObservation(probeCase, operation, request, why);
  }
  const response = await actor.rest(table.name, {
    method,
    query: `${encodeURIComponent(table.primaryKey)}=eq.${encodeURIComponent(seededId)}`,
    ...(method === "PATCH" ? { body: { [table.writableColumn ?? table.primaryKey]: table.writableValue ?? seededId } } : {}),
    prefer: "return=representation",
  });
  // Every row the request touched is listed in the answer, so an empty list is an answer too.
  const listed = response.status < 300 && Array.isArray(response.body) ? response.body.length : undefined;
  const got = listed !== undefined && listed > 0;
  if (listed === undefined && !hasNoRight(response)) {
    return failedObservation(probeCase, operation, request, why);
  }
  return makeObservation({
    probeCase,
    operation,
    request,
    status: response.status,
    body: response.body,
    effect: !got ? "none" : operation === "delete" ? "deleted" : "changed",
  });
}

const REFUSED_FOR_ITS_VALUES =
  "The database refused the test's value and not the person sending it, so this couldn't be told either way.";

/** Whether a value read back equals the one written: instants compare as instants. */
export function sameValue(read: unknown, written: unknown, isTime: boolean): boolean {
  if (read === null || read === undefined) {
    return written === null || written === undefined;
  }
  if (isTime && typeof read === "string" && typeof written === "string") {
    const left = Date.parse(read);
    const right = Date.parse(written);
    if (!Number.isNaN(left) && !Number.isNaN(right)) {
      return left === right;
    }
  }
  if (typeof read === "object" || typeof written === "object") {
    return JSON.stringify(read) === JSON.stringify(written);
  }
  return String(read) === String(written);
}

function planTable(rule: Rule, model: AppModel): TablePlan {
  const tableName = rule.type === "isolation" || rule.type === "role_access" ? rule.table : "";
  const table = findTable(model, tableName);
  if (table === undefined) {
    return {
      schema: "public",
      name: tableName,
      problem: `Table "${tableName}" is not in the app model. Run discover first.`,
    };
  }

  const primaryKey = table.columns.find((column) => column.is_primary_key === true);
  if (primaryKey === undefined) {
    return {
      schema: table.schema,
      name: table.name,
      problem: `Table "${qualified(table)}" has no primary key, so probe rows cannot be identified.`,
    };
  }

  const owner =
    rule.type === "isolation"
      ? table.columns.find((column) => column.name === rule.owner)
      : ownerColumns(table, model)[0];

  if (rule.type === "isolation" && owner === undefined) {
    return {
      schema: table.schema,
      name: table.name,
      problem: `Table "${qualified(table)}" has no "${rule.owner}" column.`,
    };
  }

  if (rule.type === "role_access" && owner === undefined) {
    return {
      schema: table.schema,
      name: table.name,
      primaryKey: primaryKey.name,
      problem: `Table "${qualified(table)}" has no column that links a row to a user, so another test user's rows cannot be identified.`,
    };
  }

  const insert = buildInsertTemplate(table, model);
  const writable = chooseWritableColumn(table, owner);

  return {
    schema: table.schema,
    name: table.name,
    ...(owner === undefined ? {} : { owner: owner.name }),
    primaryKey: primaryKey.name,
    insertTemplate: insert.template,
    ...(insert.problem === undefined ? {} : { insertProblem: insert.problem }),
    ...(writable.column === undefined ? {} : { writableColumn: writable.column.name }),
    ...(writable.value === undefined ? {} : { writableValue: writable.value }),
    ...(writable.alternative === undefined ? {} : { writableAlternative: writable.alternative }),
    ...(writable.column !== undefined && isTimeType(writable.column.data_type)
      ? { writableIsTime: true }
      : {}),
    ...(writable.problem === undefined ? {} : { updateProblem: writable.problem }),
  };
}

const OPERATION_ORDER: Operation[] = ["select", "insert", "update", "delete"];

function orderedOperations(operations: Operation[]): Operation[] {
  return OPERATION_ORDER.filter((operation) => operations.includes(operation));
}

/**
 * Who goes after somebody else's data: the two ordinary users. The admin test
 * user doesn't, because staff who may see everything aren't a fault.
 */
const ACTORS = [SEED_PERSONA_NAMES[0], SEED_PERSONA_NAMES[1]];

function planIsolation(rule: Rule & { type: "isolation" }, model: AppModel): ProbeCase[] {
  const table = planTable(rule, model);
  const cases: ProbeCase[] = [];

  for (const operation of orderedOperations(rule.operations)) {
    for (const actor of ACTORS) {
      for (const target of SEED_PERSONA_NAMES) {
        if (actor === target) {
          continue;
        }
        cases.push({
          id: `isolation:${operation}:${actor}->${target}`,
          rule: rule.id,
          persona: actor,
          description: `${actor} tries to ${operation} ${target}'s row in ${rule.table}`,
          params: { kind: "isolation", table, actor, target, operation } satisfies IsolationParams,
        });
      }
    }
  }

  return cases;
}

function planRoleAccess(rule: Rule & { type: "role_access" }, model: AppModel): ProbeCase[] {
  const table = planTable(rule, model);
  const actor = `vr_${rule.role}`;
  const cases: ProbeCase[] = [];

  for (const operation of orderedOperations(rule.operations)) {
    for (const target of SEED_PERSONA_NAMES) {
      if (target === actor) {
        continue;
      }
      cases.push({
        id: `role_access:${operation}:${actor}->${target}`,
        rule: rule.id,
        persona: actor,
        description: `${actor} (${rule.role}) should be able to ${operation} ${target}'s row in ${rule.table}`,
        params: { kind: "role_access", table, actor, target, operation } satisfies IsolationParams,
      });
    }
  }

  return cases;
}

function personaFor(
  context: ProbeContext,
  name: string,
  probeCase: ProbeCase,
  operation: Operation,
): PersonaClient | ProbeObservation {
  const persona = context.personas[name];
  if (persona === undefined) {
    return failedObservation(
      probeCase,
      operation,
      `(no client for ${name})`,
      `No seeded persona named "${name}" is available.`,
    );
  }
  return persona;
}

interface TargetRow {
  id: string;
  row: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstRow(result: RestResult): Record<string, unknown> | undefined {
  if (Array.isArray(result.body)) {
    return result.body.find(isRecord);
  }
  return isRecord(result.body) ? result.body : undefined;
}

function markerInRow(row: Record<string, unknown>): boolean {
  return Object.values(row).some(
    (value) => typeof value === "string" && /\bVR-[A-Za-z0-9_-]+/.test(value),
  );
}

async function loadTargetRow(
  client: PersonaClient,
  table: TablePlan,
  ownerValue: string,
): Promise<TargetRow | string> {
  const primaryKey = table.primaryKey;
  if (primaryKey === undefined) {
    return "The table has no primary key.";
  }

  const query =
    table.owner === undefined
      ? "select=*&limit=50"
      : `select=*&${encodeURIComponent(table.owner)}=eq.${encodeURIComponent(ownerValue)}&limit=50`;

  const result = await client.rest(table.name, { query });
  if (result.status >= 300) {
    const said = isRecord(result.body) && result.body["code"] === "42501" ? `: ${String(result.body["message"])}` : "";
    return `Reading a seeded row returned HTTP ${result.status}${said}.`;
  }

  const rows = Array.isArray(result.body) ? result.body.filter(isRecord) : [];
  const row = rows.find((candidate) => markerInRow(candidate)) ?? rows[0];
  if (row === undefined) {
    return (
      `The test user couldn't read back its own test row in ${table.name}, so the probe can't ` +
      "tell whether another user changed it. Either the table's policies don't let users read " +
      `their own rows, or ${table.owner ?? "the owner column"} isn't the column that holds the ` +
      "user's id."
    );
  }

  const id = row[primaryKey];
  if (typeof id !== "string" && typeof id !== "number") {
    return `The seeded row has no "${primaryKey}" value.`;
  }

  return { id: String(id), row };
}

async function cleanupInsert(
  repair: ProbeContext["repair"],
  table: TablePlan,
  body: Record<string, unknown>,
): Promise<void> {
  // The owner's id and the test's own text are enough to find it, and other
  // values may be stored in another form.
  const match = Object.entries(body).filter(
    ([column, value]) => column === table.owner || (typeof value === "string" && value.startsWith("VR-")),
  );
  try {
    await repair?.remove(table.name, Object.fromEntries(match));
  } catch {
    // The probe result is already recorded; cleanup is best effort.
  }
}

async function runSelect(
  probeCase: ProbeCase,
  params: IsolationParams,
  actor: PersonaClient,
  target: PersonaClient,
  seededForTarget: boolean,
): Promise<ProbeObservation> {
  const table = params.table;
  const row = await loadTargetRow(target, table, target.userId);
  // The target reading its own row proves there is something to find. When it
  // can't (the table isn't readable through the API at all, say), the seed
  // record still proves the row exists, so the actor's read still means something.
  if (typeof row === "string" && !seededForTarget) {
    return failedObservation(probeCase, "select", `GET /rest/v1/${table.name}`, row);
  }

  const owner = table.owner;
  if (owner === undefined) {
    return failedObservation(probeCase, "select", `GET /rest/v1/${table.name}`, "No owner column.");
  }

  const response = await actor.rest(table.name, {
    query: `select=*&${encodeURIComponent(owner)}=eq.${encodeURIComponent(target.userId)}&limit=10`,
  });

  return makeObservation({
    probeCase,
    operation: "select",
    request: `GET /rest/v1/${table.name}?${owner}=eq.<target>`,
    status: response.status,
    body: response.body,
  });
}

async function runInsert(
  probeCase: ProbeCase,
  params: IsolationParams,
  actor: PersonaClient,
  target: PersonaClient,
  repair: ProbeContext["repair"],
): Promise<ProbeObservation> {
  const table = params.table;
  if (table.insertTemplate === undefined || table.insertProblem !== undefined) {
    return failedObservation(
      probeCase,
      "insert",
      `POST /rest/v1/${table.name}`,
      table.insertProblem ?? "No insert row could be built.",
    );
  }

  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(table.insertTemplate)) {
    body[key] = value === USER_PLACEHOLDER ? target.userId : value;
  }
  if (table.owner !== undefined) {
    body[table.owner] = target.userId;
  }

  // The new row isn't asked for. When the sender may not read it, the database
  // refuses the whole request, and a hole in the insert rule would go unseen.
  const response = await actor.rest(table.name, {
    method: "POST",
    body,
    prefer: "return=minimal",
  });
  if (passedTheRules(response)) {
    return failedObservation(probeCase, "insert", `POST /rest/v1/${table.name}`, REFUSED_FOR_ITS_VALUES);
  }

  const created = response.status >= 200 && response.status < 300;
  if (created) {
    await cleanupInsert(repair, table, body);
  }

  return makeObservation({
    probeCase,
    operation: "insert",
    request: `POST /rest/v1/${table.name}`,
    status: response.status,
    body: response.body,
    effect: created ? "created" : "none",
  });
}

async function runUpdate(
  probeCase: ProbeCase,
  params: IsolationParams,
  actor: PersonaClient,
  target: PersonaClient,
  seededId: string | undefined,
): Promise<ProbeObservation> {
  const table = params.table;
  const column = table.writableColumn;
  if (
    table.primaryKey === undefined ||
    column === undefined ||
    table.writableValue === undefined ||
    table.updateProblem !== undefined
  ) {
    return failedObservation(
      probeCase,
      "update",
      `PATCH /rest/v1/${table.name}`,
      table.updateProblem ?? "The table has no column the probe can change.",
    );
  }

  const targetRow = await loadTargetRow(target, table, target.userId);
  if (typeof targetRow === "string") {
    return tryUnreadable(probeCase, params, actor, seededId, targetRow);
  }

  const isTime = table.writableIsTime === true;
  const before = targetRow.row[column];
  // If the row already holds the probe's value, a change couldn't be seen, so
  // write the other one.
  let value = table.writableValue;
  if (sameValue(before, value, isTime)) {
    if (table.writableAlternative === undefined) {
      return failedObservation(
        probeCase,
        "update",
        `PATCH /rest/v1/${table.name}`,
        `The test row's "${column}" already holds the only value the probe can write, so a change couldn't be seen.`,
      );
    }
    value = table.writableAlternative;
  }

  const filter = `${encodeURIComponent(table.primaryKey)}=eq.${encodeURIComponent(targetRow.id)}`;
  const response = await actor.rest(table.name, {
    method: "PATCH",
    query: filter,
    body: { [column]: value },
    prefer: "return=representation",
  });
  if (passedTheRules(response)) {
    return failedObservation(probeCase, "update", `PATCH /rest/v1/${table.name}`, REFUSED_FOR_ITS_VALUES);
  }

  const after = await target.rest(table.name, {
    query: `select=*&${filter}`,
  });
  const afterRow = firstRow(after);
  const changed = afterRow !== undefined && sameValue(afterRow[column], value, isTime);

  if (changed) {
    try {
      await target.rest(table.name, {
        method: "PATCH",
        query: filter,
        body: { [column]: targetRow.row[column] },
      });
    } catch {
      // The probe result is already recorded; cleanup is best effort.
    }
  }

  return makeObservation({
    probeCase,
    operation: "update",
    request: `PATCH /rest/v1/${table.name}?${table.primaryKey}=eq.<id>`,
    status: response.status,
    body: after.body,
    effect: changed ? "changed" : "none",
  });
}

async function runDelete(
  probeCase: ProbeCase,
  params: IsolationParams,
  actor: PersonaClient,
  target: PersonaClient,
  seededId: string | undefined,
): Promise<ProbeObservation> {
  const table = params.table;
  if (table.primaryKey === undefined) {
    return failedObservation(
      probeCase,
      "delete",
      `DELETE /rest/v1/${table.name}`,
      "No primary key.",
    );
  }

  const targetRow = await loadTargetRow(target, table, target.userId);
  if (typeof targetRow === "string") {
    return tryUnreadable(probeCase, params, actor, seededId, targetRow);
  }

  const filter = `${encodeURIComponent(table.primaryKey)}=eq.${encodeURIComponent(targetRow.id)}`;
  const response = await actor.rest(table.name, {
    method: "DELETE",
    query: filter,
  });

  const after = await target.rest(table.name, {
    query: `select=*&${filter}`,
  });
  const stillThere = firstRow(after);
  const deleted = after.status < 300 && stillThere === undefined;

  return makeObservation({
    probeCase,
    operation: "delete",
    request: `DELETE /rest/v1/${table.name}?${table.primaryKey}=eq.<id>`,
    status: response.status,
    body: after.body,
    effect: deleted ? "deleted" : "none",
  });
}

const DID: Record<string, string> = {
  select: "read another test user's rows",
  insert: "added a row in another test user's name",
  update: "changed another test user's row",
  delete: "deleted another test user's row",
};

function describeLeak(observation: ProbeObservation): string {
  const did = DID[observation.operation] ?? `${observation.operation} another test user's data`;
  return `${observation.persona} ${did} (${observation.request}, HTTP ${observation.status ?? "no response"}).`;
}

function allowedForRole(observation: ProbeObservation): boolean {
  if (observation.error !== undefined || observation.status === null) {
    return false;
  }
  if (observation.status >= 300) {
    return false;
  }
  switch (observation.operation) {
    case "select":
      return observation.count > 0;
    case "insert":
      return observation.effect === "created";
    case "update":
      return observation.effect === "changed";
    case "delete":
      return observation.effect === "deleted";
    default:
      return false;
  }
}

function judgeIsolation(observations: ProbeObservation[]): RuleJudgement {
  const leaks = observations.filter((observation) => {
    if (observation.status === null || observation.status >= 300) {
      return false;
    }
    switch (observation.operation) {
      case "select":
        return observation.count > 0;
      case "insert":
        return observation.effect === "created";
      case "update":
        return observation.effect === "changed";
      case "delete":
        return observation.effect === "deleted";
      default:
        return false;
    }
  });

  if (leaks.length > 0) {
    const first = leaks[0];
    return {
      outcome: "proven_fail",
      detail:
        first === undefined ? "A cross-persona read or write succeeded." : describeLeak(first),
      ...(first === undefined ? {} : { evidence_case: first.case }),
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
}

function judgeRoleAccess(observations: ProbeObservation[]): RuleJudgement {
  const denied = observations.filter(
    (observation) => observation.error === undefined && !allowedForRole(observation),
  );

  if (denied.length > 0) {
    const first = denied[0];
    return {
      outcome: "proven_fail",
      detail:
        first === undefined
          ? "The privileged persona could not perform an operation the rule allows."
          : `${first.persona} could not ${first.operation} another test user's row (${first.request}, HTTP ${first.status ?? "no response"}).`,
      ...(first === undefined ? {} : { evidence_case: first.case }),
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
}

export const supabaseIsolationPlugin: ProbePlugin = {
  id: "vr/supabase-isolation",
  version: "0.4.1",
  handles: ["isolation", "role_access"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule, model) {
    if (rule.type === "isolation") {
      return planIsolation(rule, model);
    }
    if (rule.type === "role_access") {
      return planRoleAccess(rule, model);
    }
    return [];
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as IsolationParams;
    const operation = params.operation;
    const actor = personaFor(context, params.actor, probeCase, operation);
    if (!("rest" in actor)) {
      return actor;
    }
    const target = personaFor(context, params.target, probeCase, operation);
    if (!("rest" in target)) {
      return target;
    }

    if (params.table.problem !== undefined) {
      return failedObservation(
        probeCase,
        operation,
        `(${operation} ${params.table.name})`,
        params.table.problem,
      );
    }

    const seededId = context.seeded?.find(
      (row) => row.table === `${params.table.schema}.${params.table.name}` && row.persona === params.target,
    )?.value;
    switch (operation) {
      case "select":
        return runSelect(
          probeCase,
          params,
          actor,
          target,
          seededId !== undefined,
        );
      case "insert":
        return runInsert(probeCase, params, actor, target, context.repair);
      case "update":
        return runUpdate(probeCase, params, actor, target, seededId);
      case "delete":
        return runDelete(probeCase, params, actor, target, seededId);
    }
  },

  judge(rule, observations) {
    return rule.type === "role_access"
      ? judgeRoleAccess(observations)
      : judgeIsolation(observations);
  },
};

export default supabaseIsolationPlugin;
export { protectedColumnsPlugin, valueToTry } from "./protected-columns.js";
export { supabaseTeamsPlugin } from "./teams.js";
