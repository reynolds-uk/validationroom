import { Client } from "pg";
import type { AccessCaller, AccessEntry } from "./access.js";
import { assertLoopbackUrl } from "./loopback.js";
import type { SeedResult } from "./seed/index.js";

// Whether somebody can add to, change or delete from a table they shouldn't.
// The local database is asked as the API would ask it: with the caller's role
// and the caller's claims, for one row the run made. Each try is a transaction
// that is rolled back whatever happens, so nothing it did is left behind.
//
// An error is only an answer when Postgres says it refused, or when it stopped
// at something it only looks at once the access rules have let the row through.
// Any other error is "unclear", and never counts as open or closed.

/** What can be tried, in the words the map uses for each: "change table public.products". */
export const TABLE_WRITES = ["add to", "change", "delete from"] as const;
export type TableWrite = (typeof TABLE_WRITES)[number];

export const writeWay = (write: TableWrite, table: string): string => `${write} table ${table}`;

/** Takes "change table public.products" apart. Undefined for any other way in. */
export function readWriteWay(way: string): { write: TableWrite; table: string } | undefined {
  const write = TABLE_WRITES.find((item) => way.startsWith(`${item} table `));
  return write === undefined ? undefined : { write, table: way.slice(write.length + " table ".length) };
}

export interface WriteDb {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  end(): Promise<void>;
}

async function connect(dbUrl: string): Promise<WriteDb> {
  const client = new Client({ connectionString: dbUrl, application_name: "validationroom-map" });
  await client.connect();
  return client;
}

interface Caller {
  who: AccessCaller;
  role: "anon" | "authenticated";
  userId?: string;
  claims: Record<string, unknown>;
}

interface Column {
  name: string;
  type: string;
  /** Filled in by the database, and can't be written to. */
  fixed: boolean;
  hasDefault: boolean;
  nullable: boolean;
  canAdd: Record<Caller["role"], boolean>;
  canChange: Record<Caller["role"], boolean>;
  /** The test row's own value, as text. */
  value: string | null;
}

interface Target {
  /** Quoted, ready for SQL. */
  table: string;
  key: Column;
  columns: Column[];
}

type Found = Pick<AccessEntry, "state" | "detail">;

const closed = (detail: string): Found => ({ state: "closed", detail });
const opened = (detail: string): Found => ({ state: "open", detail });
const unclear = (detail: string): Found => ({ state: "unclear", detail });

const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`;
/** `$1::uuid`: the value goes as text, and Postgres reads it as the column's own type. */
const placed = (at: number, column: Column): string => `$${at}::${column.type}`;

const codeOf = (error: unknown): string => {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : "";
};

const REFUSED = "42501";
const NEEDED_ELSEWHERE = "23503";
const ALREADY_THERE = "23505";

/** An error that says nothing about who may do this. Only its code is kept, because its words can hold a value. */
function stopped(error: unknown): Found {
  const code = codeOf(error);
  return unclear(`the database stopped it for another reason${code === "" ? "" : ` (error ${code})`}`);
}

const COLUMNS_SQL = `
  select a.attname as name,
         format_type(a.atttypid, a.atttypmod) as type,
         a.attgenerated <> '' or a.attidentity = 'a' as fixed,
         a.atthasdef or a.attidentity <> '' as has_default,
         not a.attnotnull as nullable,
         has_column_privilege('anon', c.oid, a.attnum, 'INSERT') as anon_add,
         has_column_privilege('authenticated', c.oid, a.attnum, 'INSERT') as authenticated_add,
         has_column_privilege('anon', c.oid, a.attnum, 'UPDATE') as anon_change,
         has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE') as authenticated_change
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = $1 and c.relname = $2 and a.attnum > 0 and not a.attisdropped
  order by a.attnum
`;

async function targetOf(db: WriteDb, name: string, row: { column: string; value: string }): Promise<Target | undefined> {
  const dot = name.indexOf(".");
  const [schema, relation] = [name.slice(0, dot), name.slice(dot + 1)];
  const described = (await db.query(COLUMNS_SQL, [schema, relation])).rows;
  const columns = described.map(
    (item): Column => ({
      name: String(item["name"]),
      type: String(item["type"]),
      fixed: item["fixed"] === true,
      hasDefault: item["has_default"] === true,
      nullable: item["nullable"] === true,
      canAdd: { anon: item["anon_add"] === true, authenticated: item["authenticated_add"] === true },
      canChange: { anon: item["anon_change"] === true, authenticated: item["authenticated_change"] === true },
      value: null,
    }),
  );
  const key = columns.find((column) => column.name === row.column);
  if (key === undefined) {
    return undefined;
  }
  const table = `${quoted(schema)}.${quoted(relation)}`;
  const list = columns.map((column, at) => `${quoted(column.name)}::text as c${at}`).join(", ");
  const [found] = (await db.query(`select ${list} from ${table} where ${quoted(key.name)} = ${placed(1, key)} limit 1`, [row.value])).rows;
  if (found === undefined) {
    return undefined;
  }
  columns.forEach((column, at) => {
    const value = found[`c${at}`];
    column.value = typeof value === "string" ? value : null;
  });
  return { table, key, columns };
}

/** Everything in here is undone, whether it worked, was refused or broke. */
async function undone<T>(db: WriteDb, work: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query("set local statement_timeout = '5s'");
    await db.query("set local lock_timeout = '2s'");
    return await work();
  } finally {
    await db.query("rollback");
  }
}

/** From here to the end of the transaction, the database sees the caller and not us. */
async function actAs(db: WriteDb, caller: Caller): Promise<void> {
  await db.query(
    `select set_config('search_path', 'public, extensions', true),
            set_config('request.headers', '{}', true),
            set_config('request.jwt.claims', $1, true),
            set_config('role', $2, true)`,
    [JSON.stringify(caller.claims), caller.role],
  );
}

const actAsOurselves = (db: WriteDb): Promise<unknown> => db.query("select set_config('role', 'none', true)");

const where = (target: Target, at: number): string => `where ${quoted(target.key.name)} = ${placed(at, target.key)}`;

async function tryDelete(db: WriteDb, target: Target, caller: Caller): Promise<Found> {
  return undone(db, async () => {
    await actAs(db, caller);
    try {
      const { rowCount } = await db.query(`delete from ${target.table} ${where(target, 1)}`, [target.key.value]);
      return (rowCount ?? 0) > 0 ? opened("deleted a test row") : closed("deleted nothing");
    } catch (error) {
      // Other tables are only looked at once the row may go.
      return codeOf(error) === NEEDED_ELSEWHERE
        ? opened("was let through to delete a test row, and only a row in another table held it back")
        : codeOf(error) === REFUSED
          ? closed("refused")
          : stopped(error);
    }
  });
}

async function change(db: WriteDb, target: Target, caller: Caller, values: readonly (readonly [Column, string | null])[]): Promise<number> {
  return undone(db, async () => {
    await actAs(db, caller);
    const set = values.map(([column], at) => `${quoted(column.name)} = ${placed(at + 1, column)}`).join(", ");
    const { rowCount } = await db.query(`update ${target.table} set ${set} ${where(target, values.length + 1)}`, [
      ...values.map(([, value]) => value),
      target.key.value,
    ]);
    return rowCount ?? 0;
  });
}

async function tryChange(db: WriteDb, target: Target, caller: Caller, ownerId: string | undefined): Promise<Found> {
  const may = target.columns.filter((column) => column.canChange[caller.role] && !column.fixed);
  const first = may.find((column) => column !== target.key) ?? may[0];
  if (first === undefined) {
    return closed("refused");
  }
  let found: Found;
  try {
    // The value it has already, so no rule about the value itself gets in the way.
    found = (await change(db, target, caller, [[first, first.value]])) > 0 ? opened("changed a test row") : closed("changed nothing");
  } catch (error) {
    found = codeOf(error) === REFUSED ? closed("refused") : stopped(error);
  }
  if (found.state === "open" || ownerId === undefined || caller.userId === undefined) {
    return found;
  }
  // A rule can say that the row must be yours afterwards and forget to say it must be yours before.
  const owner = may.filter((column) => column.value === ownerId);
  if (owner.length === 0) {
    return found;
  }
  const mine = caller.userId;
  try {
    return (await change(db, target, caller, owner.map((column) => [column, mine] as const))) > 0
      ? opened("took a test user's row as their own")
      : found;
  } catch {
    return found;
  }
}

/** How many rows name this user in any of these columns. */
async function rowsNaming(db: WriteDb, target: Target, columns: readonly Column[], userId: string): Promise<number> {
  const any = columns.map((column) => `${quoted(column.name)}::text = $1`).join(" or ");
  const { rows } = await db.query(`select count(*)::text as n from ${target.table} where ${any}`, [userId]);
  return Number(rows[0]?.["n"] ?? 0);
}

async function tryAdd(db: WriteDb, target: Target, caller: Caller, ownerId: string | undefined): Promise<Found> {
  const naming = ownerId === undefined ? [] : target.columns.filter((column) => column.value === ownerId);

  const add = (leaveOut: readonly Column[]): Promise<Found> =>
    undone(db, async () => {
      // The test row goes first, so that adding it back can't trip over itself.
      let removed = true;
      await db.query("savepoint before_removing");
      try {
        await db.query(`delete from ${target.table} ${where(target, 1)}`, [target.key.value]);
      } catch {
        await db.query("rollback to savepoint before_removing");
        removed = false;
      }
      const columns = target.columns.filter(
        (column) =>
          column.canAdd[caller.role] && !column.fixed && column.value !== null && !leaveOut.includes(column) && (removed || !column.hasDefault),
      );
      const before = ownerId === undefined || naming.length === 0 ? 0 : await rowsNaming(db, target, naming, ownerId);
      await actAs(db, caller);
      let added: number;
      try {
        const result =
          columns.length === 0
            ? await db.query(`insert into ${target.table} default values`)
            : await db.query(
                `insert into ${target.table} (${columns.map((column) => quoted(column.name)).join(", ")}) ` +
                  `values (${columns.map((column, at) => placed(at + 1, column)).join(", ")})`,
                columns.map((column) => column.value),
              );
        added = result.rowCount ?? 0;
      } catch (error) {
        // Neither of these is looked at until the access rules have let the row in.
        return codeOf(error) === ALREADY_THERE || codeOf(error) === NEEDED_ELSEWHERE
          ? opened("was let through to add a row, and only the values of the test row held it back")
          : codeOf(error) === REFUSED
            ? closed("refused")
            : stopped(error);
      }
      if (added === 0) {
        return closed("added nothing");
      }
      if (caller.userId === undefined || ownerId === undefined || naming.length === 0) {
        return opened("added a row");
      }
      // Adding a row of your own is what most apps are for. A trigger can make it one.
      await actAsOurselves(db);
      return (await rowsNaming(db, target, naming, ownerId)) > before
        ? opened("added a row in a test user's name")
        : closed("could only add a row of their own");
    });

  const asItWas = await add([]);
  const optional = naming.filter((column) => column.nullable && column !== target.key);
  if (asItWas.state !== "closed" || caller.userId !== undefined || optional.length === 0) {
    return asItWas;
  }
  // A stranger has no name to put in, and some rules let them add a row with none.
  const nameless = await add(optional);
  return nameless.state === "open" ? nameless : asItWas;
}

/** What the session says about the user, as the API would pass it on. */
function claimsIn(token: string, userId: string): Record<string, unknown> {
  try {
    const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf-8"));
    if (typeof claims === "object" && claims !== null && !Array.isArray(claims)) {
      return { ...claims, sub: userId, role: "authenticated" };
    }
  } catch {
    // Not a token that can be read: what every session has is enough.
  }
  return { sub: userId, role: "authenticated", aud: "authenticated" };
}

/**
 * For a Supabase app: tries to add to, change and delete from each table, first
 * as somebody with no session and then as a different test user. `tables` are
 * those the API serves.
 */
export async function askTableWrites(
  dbUrl: string,
  seed: Pick<SeedResult, "rows" | "skipped"> & { personas: readonly { name: string; userId: string; accessToken: string }[] },
  tables: readonly string[],
  open: (dbUrl: string) => Promise<WriteDb> = connect,
): Promise<AccessEntry[]> {
  assertLoopbackUrl(dbUrl, "database URL");
  const owner = seed.personas.find((persona) => persona.name === "vr_a");
  const other = seed.personas.find((persona) => persona.name === "vr_b");
  const callers: Caller[] = [
    { who: "a visitor", role: "anon", claims: { role: "anon" } },
    ...(other === undefined
      ? []
      : [{ who: "another user", role: "authenticated", userId: other.userId, claims: claimsIn(other.accessToken, other.userId) } as const]),
  ];
  const entries: AccessEntry[] = [];
  const all = (table: string, found: Found): void => {
    for (const { who } of callers) {
      for (const write of TABLE_WRITES) {
        entries.push({ way: writeWay(write, table), who, ...found });
      }
    }
  };

  const db = await open(dbUrl);
  try {
    for (const table of tables) {
      const row = seed.rows.find((item) => item.table === table && item.persona === "vr_a");
      if (row === undefined) {
        const why = seed.skipped.find((item) => item.table === table)?.reason;
        all(table, unclear(`no test row could be made${why === undefined ? "" : `: ${why}`}`));
        continue;
      }
      let target: Target | undefined;
      try {
        target = await targetOf(db, table, row);
      } catch {
        target = undefined;
      }
      if (target === undefined) {
        all(table, unclear("the test row couldn't be found again"));
        continue;
      }
      for (const caller of callers) {
        const found: Record<TableWrite, Found> = {
          "add to": await tryAdd(db, target, caller, owner?.userId),
          change: await tryChange(db, target, caller, owner?.userId),
          "delete from": await tryDelete(db, target, caller),
        };
        for (const write of TABLE_WRITES) {
          entries.push({ way: writeWay(write, table), who: caller.who, ...found[write] });
        }
      }
    }
  } finally {
    await db.end();
  }
  return entries;
}
