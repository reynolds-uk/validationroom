import { randomUUID } from "node:crypto";
import { assertLoopbackUrl, stripTrailingSlashes } from "../loopback.js";
import { teamPath, type TeamPath } from "../teams.js";
import type { AppModel, ColumnModel, TableModel } from "../types/app-model.js";
import type { Contract } from "../types/contract.js";
import {
  otherShapes,
  buildSeedRow,
  markerFor,
  orderTablesForSeeding,
  SeedError,
  type SeedPersona,
} from "./values.js";

export interface PersonaAccount extends SeedPersona {
  email: string;
  accessToken: string;
  claims: Record<string, string>;
}

export interface SeededRow {
  table: string;
  column: string;
  value: string;
  /** The persona the row was seeded for. */
  persona?: string;
}

/** A table that could not be seeded. Its rules are reported as not tested. */
export interface SkippedTable {
  table: string;
  reason: string;
}

export interface SeededObject {
  bucket: string;
  path: string;
}

export interface SeedResult {
  runId: string;
  personas: PersonaAccount[];
  rows: SeededRow[];
  objects: SeededObject[];
  skipped: SkippedTable[];
  /** The content type each seeded bucket accepts, for probes that upload. */
  contentTypes?: Record<string, string>;
}

export interface SeedOptions {
  runId: string;
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  contract: Contract;
  model: AppModel;
  fetchImpl?: typeof fetch;
  /**
   * Called when Supabase Auth refuses a new user with a database error, to
   * find the reason on the local copy. Returns plain sentences, or undefined.
   */
  diagnoseSignUp?: () => Promise<string | undefined>;
}

type TeardownOptions = Pick<SeedOptions, "supabaseUrl" | "serviceKey" | "fetchImpl">;

interface PersonaSpec {
  name: string;
  tag: string;
}

/** The fixed persona names every run seeds. */
export const SEED_PERSONA_NAMES = ["vr_a", "vr_b", "vr_admin"] as const;

const PERSONA_SPECS: PersonaSpec[] = [
  { name: SEED_PERSONA_NAMES[0], tag: "A" },
  { name: SEED_PERSONA_NAMES[1], tag: "B" },
  { name: SEED_PERSONA_NAMES[2], tag: "ADMIN" },
];

interface JsonResponse {
  status: number;
  body: unknown;
}

/** A run id becomes part of emails and markers, so limit it to letters, digits and underscores. */
export function newRunId(now: number = Date.now()): string {
  return `vr_${now.toString(36)}${randomUUID().replace(/-/g, "").slice(0, 6)}`;
}

function qualified(table: TableModel): string {
  return `${table.schema}.${table.name}`;
}

function tablePath(table: TableModel): string {
  if (table.schema !== "public") {
    throw new SeedError(`Cannot seed ${qualified(table)}: v0.1 seeds the public schema only.`);
  }
  return encodeURIComponent(table.name);
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function contractTables(contract: Contract): string[] {
  const tables = new Set<string>();

  for (const rule of contract.rules) {
    if (
      rule.type === "isolation" ||
      rule.type === "role_access" ||
      rule.type === "route_isolation" ||
      rule.type === "protected_columns"
    ) {
      tables.add(rule.table);
    } else if (rule.type === "team_isolation") {
      tables.add(rule.table);
      tables.add(rule.members);
    } else if ((rule.type === "check" || rule.type === "journey") && rule.table !== undefined) {
      tables.add(rule.table);
    } else if (rule.type === "private") {
      for (const table of rule.tables) {
        tables.add(table);
      }
    }
  }

  return [...tables].sort();
}

/** The teams the contract's rules are about, once each. A rule that can't be read against the app is left to its probe to explain. */
function contractTeams(contract: Contract, model: AppModel): TeamPath[] {
  const found = new Map<string, TeamPath>();
  for (const rule of contract.rules) {
    const path = rule.type === "team_isolation" ? teamPath(rule, model) : undefined;
    if (path !== undefined && !("problem" in path)) {
      found.set(`${path.members.table}.${path.members.team}`, path);
    }
  }
  return [...found.values()];
}

/** The owner column each contract table's rules name, keyed by `schema.table`. */
export function contractOwnerColumns(contract: Contract, model?: AppModel): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  for (const { members } of model === undefined ? [] : contractTeams(contract, model)) {
    owners.set(members.table, new Set([members.user]));
  }
  for (const rule of contract.rules) {
    if (
      (rule.type === "isolation" || rule.type === "protected_columns") &&
      rule.owner.length > 0
    ) {
      const columns = owners.get(rule.table) ?? new Set<string>();
      columns.add(rule.owner);
      owners.set(rule.table, columns);
    }
  }
  return owners;
}

function claimsFor(personaName: string, contract: Contract): Record<string, string> {
  const exact = contract.personas?.[personaName];
  if (exact?.claims) {
    return { ...exact.claims };
  }

  if (personaName === "vr_admin") {
    const admin = contract.personas?.["admin"];
    return admin?.claims ? { ...admin.claims } : { app_role: "admin" };
  }

  return {};
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

function errorDetail(body: unknown): string {
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    for (const key of ["message", "error_description", "error", "msg"]) {
      const value = record[key];
      if (typeof value === "string" && value.length > 0) {
        return `: ${value}`;
      }
    }
  }
  return "";
}

async function callLocal(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<JsonResponse> {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    const origin = new URL(url).origin;
    const reason = error instanceof Error ? error.message : String(error);
    throw new SeedError(`Could not reach the local Supabase instance at ${origin}: ${reason}`);
  }

  const text = await response.text();
  let body: unknown = text;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  return { status: response.status, body };
}

function readField(body: unknown, field: string, description: string): unknown {
  if (typeof body === "object" && body !== null) {
    const value = (body as Record<string, unknown>)[field];
    if (value !== undefined) {
      return value;
    }
  }
  throw new SeedError(`The local Supabase instance returned no ${description}.`);
}

async function createPersona(
  base: string,
  options: SeedOptions,
  spec: PersonaSpec,
  fetchImpl: typeof fetch,
): Promise<PersonaAccount> {
  const marker = markerFor(options.runId, spec);
  const email = `${spec.name}+${options.runId}@example.test`;
  const password = randomUUID();
  const claims = claimsFor(spec.name, options.contract);

  const created = await callLocal(fetchImpl, `${base}/auth/v1/admin/users`, {
    method: "POST",
    headers: { ...serviceHeaders(options.serviceKey), "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: { ...claims, vr_persona: spec.name, vr_marker: marker },
    }),
  });

  if (created.status >= 300) {
    // Auth's own "Database error" means the database refused the new user,
    // nearly always because a trigger on auth.users failed.
    let trigger = "";
    if (created.status >= 500) {
      let found: string | undefined;
      try {
        found = await options.diagnoseSignUp?.();
      } catch {
        found = undefined;
      }
      trigger =
        found !== undefined
          ? ` ${found}`
          : " The database refused the new user, usually because a trigger on auth.users (one that " +
            "makes a profile row, say) fails on this local copy. If `validationroom start` listed " +
            "statements it couldn't apply, the trigger probably needs one of them; " +
            ".validationroom/local-copy.json has the list.";
    }
    throw new SeedError(
      `Could not create persona "${spec.name}" (HTTP ${created.status}${errorDetail(created.body)}).${trigger}`,
    );
  }

  const userId = readField(created.body, "id", `id for persona "${spec.name}"`);
  if (typeof userId !== "string") {
    throw new SeedError(`The local Supabase instance returned a non-string id for "${spec.name}".`);
  }

  const signedIn = await callLocal(fetchImpl, `${base}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: options.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (signedIn.status >= 300) {
    throw new SeedError(
      `Could not sign in persona "${spec.name}" (HTTP ${signedIn.status}${errorDetail(signedIn.body)}).`,
    );
  }

  const accessToken = readField(signedIn.body, "access_token", `session for "${spec.name}"`);
  if (typeof accessToken !== "string") {
    throw new SeedError(
      `The local Supabase instance returned a non-string token for "${spec.name}".`,
    );
  }

  return { ...spec, email, userId, accessToken, claims };
}

const MOST_SHAPES = 30;

/** The column behind a failed check constraint, by the constraint's name: organizations_slug_check is about slug. */
function refusedColumn(table: TableModel, row: Record<string, unknown>, response: JsonResponse): ColumnModel | undefined {
  const body = typeof response.body === "object" && response.body !== null ? (response.body as Record<string, unknown>) : {};
  if (response.status < 400 || body["code"] !== "23514") {
    return undefined;
  }
  const constraint = /check constraint "([^"]+)"/.exec(String(body["message"] ?? ""))?.[1] ?? "";
  return table.columns
    .filter(
      (column) =>
        column.name in row && column.foreign_key === undefined && column.enum_values === undefined && constraint.includes(column.name),
    )
    .sort((left, right) => right.name.length - left.name.length)[0];
}

async function insertRow(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  table: TableModel,
  row: Record<string, unknown>,
  marker: string,
): Promise<Record<string, unknown>> {
  const send = (): Promise<JsonResponse> =>
    callLocal(fetchImpl, `${base}/rest/v1/${tablePath(table)}`, {
      method: "POST",
      headers: {
        ...serviceHeaders(options.serviceKey),
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify(row),
    });
  let response = await send();
  // A check constraint wants a value of another shape, such as a slug. The
  // refusal names it, so that column is given the next one to try.
  const shapes = new Map<string, unknown[]>();
  for (let tries = 0; tries < MOST_SHAPES; tries += 1) {
    const column = refusedColumn(table, row, response);
    if (column === undefined) {
      break;
    }
    const left = shapes.get(column.name) ?? otherShapes(column, marker);
    shapes.set(column.name, left);
    if (left.length === 0) {
      break;
    }
    row = { ...row, [column.name]: left.shift() };
    response = await send();
  }

  if (response.status >= 300) {
    throw new SeedError(
      `Could not seed ${qualified(table)} (HTTP ${response.status}${errorDetail(response.body)}).`,
    );
  }

  const first = Array.isArray(response.body) ? response.body[0] : undefined;
  if (typeof first !== "object" || first === null) {
    throw new SeedError(`Could not seed ${qualified(table)}: the insert returned no row.`);
  }

  return first as Record<string, unknown>;
}

/** The row a sign-up trigger made for this persona, keyed by its user id, if there is one. */
async function findPersonaRow(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  table: TableModel,
  keyColumn: string,
  userId: string,
): Promise<Record<string, unknown> | undefined> {
  const response = await callLocal(
    fetchImpl,
    `${base}/rest/v1/${tablePath(table)}?${encodeURIComponent(keyColumn)}=eq.${encodeURIComponent(userId)}&select=*`,
    { method: "GET", headers: serviceHeaders(options.serviceKey) },
  );
  if (response.status >= 300 || !Array.isArray(response.body)) {
    return undefined;
  }
  const first = response.body[0];
  return typeof first === "object" && first !== null
    ? (first as Record<string, unknown>)
    : undefined;
}

const TEXT = "text/plain; charset=utf-8";

/**
 * A content type a bucket accepts, from its allowed_mime_types. Buckets with
 * no list take anything, and get text. A bucket for images gets image/png:
 * storage checks the declared type, and the probes only look for the marker.
 */
export function contentTypeFor(allowed: unknown): string {
  if (!Array.isArray(allowed)) {
    return TEXT;
  }
  const types = allowed
    .filter((type): type is string => typeof type === "string")
    .map((type) => type.trim().toLowerCase())
    .filter((type) => type.length > 0);
  const first = types[0];
  if (first === undefined) {
    return TEXT;
  }
  if (types.some((type) => type === "*/*" || type === "*" || type === "text/*" || type === "text/plain")) {
    return "text/plain";
  }
  if (first.endsWith("/*")) {
    const major = first.slice(0, -2);
    const concrete: Record<string, string> = {
      image: "image/png",
      video: "video/mp4",
      audio: "audio/mpeg",
      application: "application/octet-stream",
    };
    return concrete[major] ?? `${major}/octet-stream`;
  }
  return first;
}

async function bucketContentType(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  bucket: string,
): Promise<string> {
  const response = await callLocal(fetchImpl, `${base}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
    method: "GET",
    headers: serviceHeaders(options.serviceKey),
  });
  if (response.status >= 300 || typeof response.body !== "object" || response.body === null) {
    return TEXT;
  }
  return contentTypeFor((response.body as Record<string, unknown>)["allowed_mime_types"]);
}

async function uploadMarkerObject(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  bucket: string,
  path: string,
  marker: string,
  contentType: string = TEXT,
): Promise<void> {
  const response = await callLocal(
    fetchImpl,
    `${base}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(path)}`,
    {
      method: "POST",
      headers: {
        ...serviceHeaders(options.serviceKey),
        "Content-Type": contentType,
        "x-upsert": "true",
      },
      body: marker,
    },
  );

  if (response.status >= 300) {
    throw new SeedError(
      `Could not upload a marker object to bucket "${bucket}" (HTTP ${response.status}${errorDetail(response.body)}).`,
    );
  }
}

/**
 * Creates the three personas and their marker rows and objects. On failure it
 * tears down whatever it had created, then rethrows the original error.
 */
export async function seedApp(options: SeedOptions): Promise<SeedResult> {
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");

  if (!/^[A-Za-z0-9_]+$/.test(options.runId)) {
    throw new SeedError(
      `Run id "${options.runId}" may only contain letters, digits and underscores.`,
    );
  }

  const base = stripTrailingSlashes(options.supabaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  const result: SeedResult = {
    runId: options.runId,
    personas: [],
    rows: [],
    objects: [],
    skipped: [],
  };

  try {
    for (const spec of PERSONA_SPECS) {
      result.personas.push(await createPersona(base, options, spec, fetchImpl));
    }

    const modelTables = new Map<string, TableModel>();
    for (const table of options.model.tables) {
      modelTables.set(qualified(table), table);
    }

    // A rule may name a view. A view holds no rows of its own, so the tables
    // it reads are seeded instead.
    const viewTables = new Map<string, string[]>();
    for (const view of options.model.views ?? []) {
      viewTables.set(`${view.schema}.${view.name}`, view.base_tables);
    }
    const tableNames = [
      ...new Set(contractTables(options.contract).flatMap((name) => viewTables.get(name) ?? [name])),
    ].sort();

    const tables = withParentTables(
      tableNames.map((name) => {
        const table = modelTables.get(name);
        if (table === undefined) {
          throw new SeedError(
            `Contract table "${name}" is not in the app model. Run discover first.`,
          );
        }
        return table;
      }),
      modelTables,
    );

    const ownerColumns = contractOwnerColumns(options.contract, options.model);
    const seededIds = new Map<string, Map<string, string>>();
    for (const persona of result.personas) {
      seededIds.set(persona.name, new Map<string, string>());
    }

    for (const table of orderTablesForSeeding(tables)) {
      // A table that can't be seeded is skipped, not fatal: its rules come back
      // not_tested with the reason, and the rest of the run carries on. Tables
      // that depend on it fail to build a row and are skipped the same way.
      try {
        for (const persona of result.personas) {
          await seedRowFor(
            base,
            options,
            fetchImpl,
            table,
            persona,
            seededIds,
            result,
            ownerColumns.get(qualified(table)),
          );
        }
      } catch (error) {
        if (!(error instanceof SeedError) || /Could not reach/.test(error.message)) {
          throw error;
        }
        result.skipped.push({ table: qualified(table), reason: error.message });
        for (const ids of seededIds.values()) {
          ids.delete(qualified(table));
        }
      }
    }

    for (const team of contractTeams(options.contract, options.model)) {
      if (result.skipped.some((skip) => skip.table === team.members.table)) {
        continue;
      }
      try {
        for (const persona of result.personas) {
          await joinOwnTeam(base, options, fetchImpl, team, persona, seededIds.get(persona.name), result.rows, modelTables);
        }
      } catch (error) {
        if (!(error instanceof SeedError) || /Could not reach/.test(error.message)) {
          throw error;
        }
        result.skipped.push({ table: team.members.table, reason: error.message });
      }
    }

    const buckets = new Set<string>();
    for (const rule of options.contract.rules) {
      if (rule.type === "storage_private") {
        buckets.add(rule.bucket);
      }
    }

    for (const bucket of buckets) {
      const contentType = await bucketContentType(base, options, fetchImpl, bucket);
      if (contentType !== TEXT) {
        result.contentTypes = { ...result.contentTypes, [bucket]: contentType };
      }
      for (const persona of result.personas) {
        const path = `${persona.userId}/${markerFor(options.runId, persona)}.txt`;
        await uploadMarkerObject(
          base,
          options,
          fetchImpl,
          bucket,
          path,
          markerFor(options.runId, persona),
          contentType,
        );
        result.objects.push({ bucket, path });
      }
    }

    return result;
  } catch (error) {
    try {
      await teardownApp(options, result);
    } catch {
      // Keep the original failure; the seeding error is the useful one.
    }
    throw error;
  }
}

/**
 * Adds every public table the given tables point at through a foreign key,
 * nullable or not, so a rule's table gets real parent rows even when no rule
 * names the parent. A nullable key often still has to be set because of a
 * check (one of two columns must be filled, say).
 */
export function withParentTables(
  tables: TableModel[],
  modelTables: ReadonlyMap<string, TableModel>,
): TableModel[] {
  const result = new Map(tables.map((table) => [qualified(table), table]));
  const queue = [...tables];
  for (let table = queue.shift(); table !== undefined; table = queue.shift()) {
    for (const column of table.columns) {
      const target = column.foreign_key?.table;
      if (target === undefined || result.has(target)) {
        continue;
      }
      const parent = modelTables.get(target);
      if (parent !== undefined) {
        result.set(target, parent);
        queue.push(parent);
      }
    }
  }
  return [...result.values()];
}

async function seedRowFor(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  table: TableModel,
  persona: PersonaAccount,
  seededIds: Map<string, Map<string, string>>,
  result: SeedResult,
  ownerColumns?: ReadonlySet<string>,
): Promise<void> {
  const personaIds = seededIds.get(persona.name);
  if (personaIds === undefined) {
    throw new SeedError(`No seed state for persona "${persona.name}".`);
  }

  const primaryKey = table.columns.find((column) => column.is_primary_key === true);
  if (primaryKey === undefined) {
    throw new SeedError(`Cannot seed ${qualified(table)}: it has no single primary key to record.`);
  }

  const context = {
    runId: options.runId,
    persona,
    seededIds: personaIds,
    ...(ownerColumns === undefined ? {} : { ownerColumns }),
  };
  let inserted: Record<string, unknown>;
  try {
    inserted = await insertRow(base, options, fetchImpl, table, buildSeedRow(table, context), markerFor(options.runId, persona));
  } catch (error) {
    if (!(error instanceof SeedError) || !error.message.includes("HTTP 409")) {
      throw error;
    }
    // A table keyed by the user's own id (a profiles table, say) often gets its
    // row from the app's own sign-up trigger as soon as the persona is created.
    // That row belongs to the persona already, so use it.
    // Look it up by the primary key, then by each owner column the rules name
    // (a profiles table keyed by its own id with a unique user_id, say).
    let existing: Record<string, unknown> | undefined;
    for (const column of [primaryKey.name, ...(ownerColumns ?? [])]) {
      const keyed = column === primaryKey.name;
      if (keyed && primaryKey.name !== "id" && ownerColumns?.has(column) !== true) {
        continue;
      }
      existing = await findPersonaRow(base, options, fetchImpl, table, column, persona.userId);
      if (existing !== undefined) {
        break;
      }
    }
    if (existing !== undefined) {
      inserted = existing;
    } else {
      // Otherwise it's usually a unique number column that every persona
      // filled with 1: try once more with random numbers.
      const retry = buildSeedRow(table, { ...context, vary: true });
      inserted = await insertRow(base, options, fetchImpl, table, retry, markerFor(options.runId, persona));
    }
  }

  const value = inserted[primaryKey.name];
  if (typeof value !== "string" && typeof value !== "number") {
    throw new SeedError(
      `Cannot seed ${qualified(table)}: the inserted row has no primary key value.`,
    );
  }

  personaIds.set(qualified(table), String(value));
  // A row from a sign-up trigger is recorded too, so teardown removes it.
  result.rows.push({
    table: qualified(table),
    column: primaryKey.name,
    value: String(value),
    persona: persona.name,
  });
}

const ACTIVE = /^(?:active|accepted|approved|confirmed|joined|enabled|member)$/i;

/**
 * Makes sure each test user is a full member of their own team. A sign-up
 * trigger may have put them in another one, the row may have been made before
 * the team was, and an app may start members off as invited.
 */
async function joinOwnTeam(
  base: string,
  options: SeedOptions,
  fetchImpl: typeof fetch,
  { teams, members }: TeamPath,
  persona: PersonaAccount,
  ids: Map<string, string> | undefined,
  rows: SeededRow[],
  modelTables: ReadonlyMap<string, TableModel>,
): Promise<void> {
  const table = modelTables.get(members.table);
  const team = ids?.get(teams);
  const key = table?.columns.find((column) => column.is_primary_key === true);
  const id = ids?.get(members.table);
  if (table === undefined || key === undefined || team === undefined || id === undefined) {
    throw new SeedError(`Couldn't put the test user in a team: there is no test row in ${teams} or ${members.table}.`);
  }
  // The key may be the team itself (a table keyed by team and user), so the user is named as well.
  const where = [
    [key.name, id],
    [members.user, persona.userId],
  ]
    .map(([column, value]) => `${encodeURIComponent(column ?? "")}=eq.${encodeURIComponent(value ?? "")}`)
    .join("&");
  const url = `${base}/rest/v1/${tablePath(table)}?${where}`;
  const read = await callLocal(fetchImpl, `${url}&select=*`, { method: "GET", headers: serviceHeaders(options.serviceKey) });
  const row = Array.isArray(read.body) ? (read.body[0] as Record<string, unknown> | undefined) : undefined;
  if (row === undefined) {
    throw new SeedError(`Couldn't find the test user's own row in ${members.table}.`);
  }

  const change: Record<string, unknown> = {};
  if (String(row[members.team]) !== team) {
    change[members.team] = team;
  }
  for (const column of table.columns) {
    const value = row[column.name];
    if (/^(?:status|state|membership_status)$/.test(column.name) && typeof value === "string" && !ACTIVE.test(value)) {
      const active = column.enum_values?.find((label) => ACTIVE.test(label)) ?? (column.enum_values === undefined ? "active" : undefined);
      if (active !== undefined) {
        change[column.name] = active;
      }
    } else if (/^(?:is_)?(?:active|accepted|approved|confirmed)$/.test(column.name) && value === false) {
      change[column.name] = true;
    } else if (/^(?:accepted|joined|confirmed|approved)_at$/.test(column.name) && value === null) {
      change[column.name] = new Date().toISOString();
    }
  }
  if (Object.keys(change).length === 0) {
    return;
  }
  const changed = await callLocal(fetchImpl, url, {
    method: "PATCH",
    headers: { ...serviceHeaders(options.serviceKey), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(change),
  });
  if (changed.status >= 300) {
    throw new SeedError(
      `Couldn't put the test user in their own team in ${members.table} (HTTP ${changed.status}${errorDetail(changed.body)}).`,
    );
  }
  if (key.name === members.team && change[members.team] !== undefined) {
    // The team is part of the key, so the row is now found by the new one.
    ids?.set(members.table, team);
    const recorded = rows.find((candidate) => candidate.table === members.table && candidate.persona === persona.name);
    if (recorded !== undefined) {
      recorded.value = team;
    }
  }
}

function isMissing(status: number, body: unknown): boolean {
  if (status === 404) {
    return true;
  }
  const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
  return /not.?found|does not exist|could not find the table/i.test(text);
}

/**
 * Deletes exactly what a seed run recorded, newest first, then the personas.
 * Idempotent, and it tolerates a partial seed.
 */
export async function teardownApp(options: TeardownOptions, seed: SeedResult): Promise<void> {
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");
  const base = stripTrailingSlashes(options.supabaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const failures: string[] = [];

  for (const object of [...seed.objects].reverse()) {
    const response = await callLocal(
      fetchImpl,
      `${base}/storage/v1/object/${encodeURIComponent(object.bucket)}/${encodePath(object.path)}`,
      {
        method: "DELETE",
        headers: serviceHeaders(options.serviceKey),
      },
    );

    if (response.status >= 300 && !isMissing(response.status, response.body)) {
      failures.push(`object ${object.bucket}/${object.path} (HTTP ${response.status})`);
    }
  }

  for (const row of [...seed.rows].reverse()) {
    const [schema, name] = row.table.split(".");
    if (schema !== "public" || name === undefined) {
      failures.push(`row ${row.table} (unsupported schema)`);
      continue;
    }

    const query = `${encodeURIComponent(row.column)}=eq.${encodeURIComponent(row.value)}`;
    const response = await callLocal(
      fetchImpl,
      `${base}/rest/v1/${encodeURIComponent(name)}?${query}`,
      {
        method: "DELETE",
        headers: serviceHeaders(options.serviceKey),
      },
    );

    if (response.status >= 300 && !isMissing(response.status, response.body)) {
      failures.push(`row ${row.table}.${row.column} (HTTP ${response.status})`);
    }
  }

  for (const persona of [...seed.personas].reverse()) {
    const response = await callLocal(
      fetchImpl,
      `${base}/auth/v1/admin/users/${encodeURIComponent(persona.userId)}`,
      {
        method: "DELETE",
        headers: serviceHeaders(options.serviceKey),
      },
    );

    if (response.status >= 300 && !isMissing(response.status, response.body)) {
      failures.push(`persona ${persona.name} (HTTP ${response.status})`);
    }
  }

  if (failures.length > 0) {
    throw new SeedError(`Teardown left ${failures.length} item(s) behind: ${failures.join("; ")}`);
  }
}

/**
 * Seeds, runs the work and always tears down afterwards. A teardown failure is
 * reported only when the work itself succeeded: it is thrown, or passed to
 * `onTeardownError` when given, so the caller can keep the work's result.
 */
export async function withSeededApp<T>(
  options: SeedOptions,
  work: (seed: SeedResult) => Promise<T>,
  onTeardownError?: (error: Error) => void,
): Promise<T> {
  const seed = await seedApp(options);

  let result: T;
  try {
    result = await work(seed);
  } catch (error) {
    try {
      await teardownApp(options, seed);
    } catch {
      // Keep the error from the work; it is the one that explains the run.
    }
    throw error;
  }

  try {
    await teardownApp(options, seed);
  } catch (error) {
    if (onTeardownError === undefined) {
      throw error;
    }
    onTeardownError(error instanceof Error ? error : new Error(String(error)));
  }
  return result;
}
