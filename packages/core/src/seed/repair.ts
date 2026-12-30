import { assertLoopbackUrl, stripTrailingSlashes } from "../loopback.js";
import type { AppModel } from "../types/app-model.js";
import type { SeedResult } from "./index.js";

// Puts back what a probe changed when a rule turned out to be broken. A test
// user who has just let themselves into another team would otherwise still be in
// it for the next probe. It uses the service-role key, which a plugin never
// gets, and it only touches rows that belong to this run.

type Row = Record<string, unknown>;

/** What a plugin may ask for. It can't read anything with it. */
export interface RowRepair {
  /** Deletes rows a probe added that match every value given. Returns how many. */
  remove(table: string, match: Row): Promise<number>;
  /** Puts a seeded row back as it was, whether it was changed or deleted. `now` finds it as it is now. */
  restore(table: string, now: Row, before: Row): Promise<void>;
}

export interface RepairOptions {
  supabaseUrl: string;
  serviceKey: string;
  model: AppModel;
  seed: Pick<SeedResult, "runId" | "personas" | "rows">;
  fetchImpl?: typeof fetch;
}

const filterFor = (match: Row): string =>
  Object.entries(match)
    .map(([column, value]) => `${encodeURIComponent(column)}=eq.${encodeURIComponent(String(value))}`)
    .join("&");

export function createRowRepair(options: RepairOptions): RowRepair {
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");
  const base = stripTrailingSlashes(options.supabaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const runValues = new Set([
    ...options.seed.personas.map((persona) => persona.userId),
    ...options.seed.rows.map((row) => row.value),
  ]);

  const tableNamed = (name: string) => {
    const table = options.model.tables.find((candidate) => candidate.schema === "public" && candidate.name === name);
    if (table === undefined) {
      throw new Error(`Can't put back a row in ${name}: it isn't in the app model.`);
    }
    return table;
  };
  /** A row this run made or was given: it names one of the run's own users or rows. */
  const isOurs = (row: Row): boolean => Object.values(row).some((value) => runValues.has(String(value)));
  const isSeeded = (name: string, row: Row): boolean => {
    // A table keyed by team and user has several rows with the same first key, so the user is checked too.
    const several = tableNamed(name).columns.filter((column) => column.is_primary_key === true).length > 1;
    return options.seed.rows.some((seeded) => {
      const owner = options.seed.personas.find((persona) => persona.name === seeded.persona)?.userId;
      return (
        seeded.table === `public.${name}` &&
        String(row[seeded.column]) === seeded.value &&
        (!several || owner === undefined || Object.values(row).some((value) => value === owner))
      );
    });
  };

  const call = async (name: string, query: string, method: string, body?: Row): Promise<unknown> => {
    const response = await fetchImpl(`${base}/rest/v1/${encodeURIComponent(name)}${query === "" ? "" : `?${query}`}`, {
      method,
      headers: {
        apikey: options.serviceKey,
        Authorization: `Bearer ${options.serviceKey}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json", Prefer: "return=minimal" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    if (response.status >= 300) {
      throw new Error(`Couldn't put back a test row in ${name} (HTTP ${response.status}).`);
    }
    return text.length === 0 ? undefined : JSON.parse(text);
  };
  const rowsWhere = async (name: string, match: Row): Promise<Row[]> => {
    if (Object.keys(match).length === 0) {
      return [];
    }
    const rows = await call(name, `select=*&${filterFor(match)}&limit=50`, "GET");
    return Array.isArray(rows) ? (rows as Row[]).filter(isOurs) : [];
  };
  const keyOf = (name: string, row: Row): Row => {
    const keys = tableNamed(name).columns.filter((column) => column.is_primary_key === true);
    if (keys.length === 0) {
      throw new Error(`Can't put back a row in ${name}: it has no primary key.`);
    }
    return Object.fromEntries(keys.map((column) => [column.name, row[column.name]]));
  };

  return {
    async remove(name, match) {
      const added = (await rowsWhere(tableNamed(name).name, match)).filter((row) => !isSeeded(name, row));
      for (const row of added) {
        await call(name, filterFor(keyOf(name, row)), "DELETE");
      }
      return added.length;
    },

    async restore(name, now, before) {
      if (!isSeeded(tableNamed(name).name, before)) {
        throw new Error(`Won't put back a row in ${name} that this run didn't make.`);
      }
      const [row] = await rowsWhere(name, now);
      if (row === undefined) {
        await call(name, "", "POST", before);
        return;
      }
      const changed = Object.entries(before).filter(([column, value]) => JSON.stringify(row[column]) !== JSON.stringify(value));
      if (changed.length > 0) {
        await call(name, filterFor(keyOf(name, row)), "PATCH", Object.fromEntries(changed));
      }
    },
  };
}
