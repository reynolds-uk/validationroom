import { randomInt, randomUUID } from "node:crypto";
import type { ColumnModel, TableModel } from "../types/app-model.js";

/** Marker rows are recognisable and can only come from a seed run. */
export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedError";
  }
}

export interface SeedPersona {
  name: string;
  tag: string;
  userId: string;
}

export interface RowContext {
  runId: string;
  persona: SeedPersona;
  /** Primary key value already seeded for this persona, keyed by `schema.table`. */
  seededIds: ReadonlyMap<string, string>;
  /**
   * Set on a retry after a uniqueness clash: numbers become random instead of 1,
   * so a unique number column (an issue number, say) gets a fresh value.
   */
  vary?: boolean;
  /**
   * The columns the contract names as this table's owner. They always get the
   * persona's user id, whatever their type, default or foreign key says, because
   * the probes find a persona's rows by that column. Apps often leave out the
   * foreign key to auth.users, or default the column to auth.uid(), which is
   * empty when seeding with the service key.
   */
  ownerColumns?: ReadonlySet<string>;
}

const OMIT = Symbol("omit");

export function markerFor(runId: string, persona: Pick<SeedPersona, "tag">): string {
  return `VR-${runId}-${persona.tag}`;
}

function qualified(table: TableModel): string {
  return `${table.schema}.${table.name}`;
}

/**
 * Builds one marker row for a persona. Columns the database can fill itself
 * (defaults, nullable columns) are left out. Foreign keys are pointed at the
 * row already seeded for the same persona, or at the persona's auth user.
 */
export function buildSeedRow(table: TableModel, context: RowContext): Record<string, unknown> {
  const row: Record<string, unknown> = {};

  for (const column of table.columns) {
    const value = valueForColumn(table, column, context);
    if (value !== OMIT) {
      row[column.name] = value;
    }
  }

  return row;
}

function valueForColumn(
  table: TableModel,
  column: ColumnModel,
  context: RowContext,
): unknown | typeof OMIT {
  if (context.ownerColumns?.has(column.name) === true) {
    return context.persona.userId;
  }

  if (column.foreign_key) {
    const target = column.foreign_key.table;
    if (target === "auth.users") {
      return context.persona.userId;
    }

    const seeded = context.seededIds.get(target);
    if (seeded !== undefined) {
      return seeded;
    }

    return omitOrFail(table, column, `no seeded row for ${target}`);
  }

  if (column.is_primary_key) {
    if (column.default !== undefined || column.nullable) {
      return OMIT;
    }
    return scalarValue(column, context);
  }

  if (column.default !== undefined || column.nullable) {
    return OMIT;
  }

  return scalarValue(column, context);
}

function omitOrFail(table: TableModel, column: ColumnModel, reason: string): typeof OMIT {
  if (column.nullable || column.default !== undefined) {
    return OMIT;
  }
  throw new SeedError(
    `Cannot seed ${qualified(table)}: column "${column.name}" is required but ${reason}.`,
  );
}

function scalarValue(column: ColumnModel, context: RowContext): unknown {
  const type = column.data_type.toLowerCase();
  const marker = markerFor(context.runId, context.persona);

  if (column.enum_values !== undefined && column.enum_values.length > 0) {
    return type.endsWith("[]") ? [column.enum_values[0]] : column.enum_values[0];
  }

  if (type === "boolean") {
    return true;
  }

  if (type === "uuid") {
    return randomUUID();
  }

  if (type.endsWith("[]")) {
    // One element, not none: arrays often carry a "not empty" check.
    const element = scalarValue({ ...column, data_type: type.slice(0, -2) }, context);
    return [element];
  }

  if (type === "json" || type === "jsonb") {
    return {};
  }

  if (isNumericType(type)) {
    return context.vary === true ? 100_000 + randomInt(900_000) : 1;
  }

  if (type === "date") {
    // The Monday of this week: a plain date that also meets "start of week" checks.
    return startOfWeek(new Date());
  }

  if (isTimeType(type)) {
    return new Date().toISOString();
  }

  if (isTextType(type)) {
    const text = column.name.includes("email") ? `${marker.toLowerCase()}@example.test` : marker;
    // Respect a length limit such as char(2) or varchar(8).
    const limit = /\((\d+)\)/.exec(type)?.[1];
    return limit === undefined ? text : text.slice(0, Number(limit));
  }

  throw new SeedError(
    `Cannot seed a required "${column.data_type}" column ("${column.name}") without a default.`,
  );
}

/**
 * Other values for a column whose check constraint turned the usual one down:
 * a slug, a phone number, a web address, a code. The numbers are ones set aside
 * for made-up use, and example.test belongs to nobody.
 */
export function otherShapes(column: ColumnModel, marker: string): unknown[] {
  const type = column.data_type.toLowerCase();
  if (isNumericType(type)) {
    return [100, 0, 5, 10, 1000, new Date().getUTCFullYear()];
  }
  if (!isTextType(type)) {
    return [];
  }
  const slug = marker.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const compact = slug.replaceAll("-", "").slice(-16);
  const digits = String(randomInt(1000)).padStart(3, "0");
  const phones = [`+447700900${digits}`, `07700900${digits}`];
  const others = [slug, compact, `https://example.test/${slug}`, `${slug}@example.test`, compact.toUpperCase(), "GBP", "en", "#1f2937", "12:00"];
  const all = /phone|mobile|whatsapp|\btel/i.test(column.name) ? [...phones, ...others] : [...others, ...phones];
  const limit = Number(/\((\d+)\)/.exec(type)?.[1] ?? Infinity);
  return all.filter((value) => value.length <= limit);
}

/** The Monday of the week containing `day`, as YYYY-MM-DD in UTC. */
export function startOfWeek(day: Date): string {
  const monday = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function isNumericType(type: string): boolean {
  return /^(smallint|integer|bigint|numeric|decimal|real|double precision)/.test(type);
}

function isTimeType(type: string): boolean {
  return /^(timestamp|date|time)\b/.test(type);
}

function isTextType(type: string): boolean {
  return /^(text|character varying|character|varchar|citext)\b/.test(type);
}

/**
 * Orders tables so a table is seeded after everything it references. Throws on
 * a cycle, which the generic seeder cannot satisfy.
 */
export function orderTablesForSeeding(tables: TableModel[]): TableModel[] {
  // A table that points at itself (a referred_by column, say) needs nothing
  // seeded first. When tables point at each other, a nullable key can wait:
  // its column is left empty, so it's ignored in the order before giving up.
  return (
    orderBy(tables, true) ??
    orderBy(tables, false) ??
    (() => {
      throw new SeedError(
        `Cannot seed: foreign key cycle between ${tables.map(qualified).sort().join(", ")}.`,
      );
    })()
  );
}

function orderBy(tables: TableModel[], includeNullable: boolean): TableModel[] | undefined {
  const byName = new Map<string, TableModel>();
  for (const table of tables) {
    byName.set(qualified(table), table);
  }

  const dependencies = new Map<string, string[]>();
  for (const [name, table] of byName) {
    const targets = new Set<string>();
    for (const column of table.columns) {
      const target = column.foreign_key?.table;
      if (
        target !== undefined &&
        target !== "auth.users" &&
        target !== name &&
        byName.has(target) &&
        (includeNullable || !column.nullable)
      ) {
        targets.add(target);
      }
    }
    dependencies.set(name, [...targets]);
  }

  const remaining = new Set(byName.keys());
  const ordered: TableModel[] = [];

  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter((name) => (dependencies.get(name) ?? []).every((dep) => !remaining.has(dep)))
      .sort();

    if (ready.length === 0) {
      return undefined;
    }

    for (const name of ready) {
      remaining.delete(name);
      const table = byName.get(name);
      if (table === undefined) {
        throw new SeedError(`Cannot seed: table "${name}" disappeared while ordering.`);
      }
      ordered.push(table);
    }
  }

  return ordered;
}
