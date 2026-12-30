import { Client } from "pg";
import type {
  FunctionModel,
  RlsPolicy,
  StorageBucket,
  TableModel,
  ViewModel,
} from "../types/app-model.js";

export interface DatabaseModel {
  tables: TableModel[];
  views: ViewModel[];
  functions: FunctionModel[];
  storage_buckets: StorageBucket[];
}

interface TableRow {
  schema: string;
  name: string;
  rls_enabled: boolean;
}

interface ColumnRow {
  schema: string;
  table_name: string;
  name: string;
  data_type: string;
  nullable: boolean;
  default_expr: string | null;
  enum_values: string[] | null;
  position: number;
}

interface PrimaryKeyRow {
  schema: string;
  table_name: string;
  column_name: string;
}

interface ForeignKeyRow {
  schema: string;
  table_name: string;
  column_name: string;
  foreign_schema: string;
  foreign_table: string;
  foreign_column: string;
}

interface PolicyRow {
  schema: string;
  table_name: string;
  name: string;
  command: string;
  roles: string | null;
  using_expr: string | null;
  with_check: string | null;
}

interface BucketRow {
  id: string;
  name: string;
  public: boolean;
}

const TABLES_SQL = `
  select n.nspname as schema, c.relname as name, c.relrowsecurity as rls_enabled
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname = 'public'
  order by c.relname
`;

// Views and materialised views, with what decides whether the API serves them
// and whose rights they run with. A materialised view holds stored rows, so it
// never applies row level security. Only catalog tables are read.
const VIEWS_SQL = `
  select n.nspname as schema, c.relname as name,
         c.relkind = 'v' and coalesce(
           (select o.option_value = 'true' from pg_options_to_table(c.reloptions) o
             where o.option_name = 'security_invoker'), false) as security_invoker,
         coalesce((select has_table_privilege(r.oid, c.oid, 'SELECT') from pg_roles r
                    where r.rolname = 'anon'), false) as anon_can_select,
         coalesce((select has_table_privilege(r.oid, c.oid, 'SELECT') from pg_roles r
                    where r.rolname = 'authenticated'), false) as authenticated_can_select,
         coalesce((select array_agg(distinct (dn.nspname || '.' || dc.relname)::text)
                     from pg_rewrite w
                     join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid
                                     and d.refclassid = 'pg_class'::regclass
                     join pg_class dc on dc.oid = d.refobjid and dc.relkind in ('r', 'p')
                     join pg_namespace dn on dn.oid = dc.relnamespace
                    where w.ev_class = c.oid), '{}') as base_tables
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('v', 'm') and n.nspname = 'public'
  order by c.relname
`;

// Functions the API can call (PostgREST serves them at /rpc/<name>). Trigger
// functions and ones an extension installed are left out.
const FUNCTIONS_SQL = `
  select n.nspname as schema, p.proname as name, bool_or(p.prosecdef) as security_definer,
         bool_or(coalesce((select has_function_privilege(r.oid, p.oid, 'EXECUTE') from pg_roles r
                            where r.rolname = 'anon'), false)) as anon_can_execute,
         bool_or(coalesce((select has_function_privilege(r.oid, p.oid, 'EXECUTE') from pg_roles r
                            where r.rolname = 'authenticated'), false)) as authenticated_can_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
    and not exists (select 1 from pg_depend d
                     where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  group by 1, 2
  order by 2
`;

const COLUMNS_SQL = `
  select n.nspname as schema, c.relname as table_name, a.attname as name,
         format_type(a.atttypid, a.atttypmod) as data_type,
         not a.attnotnull as nullable,
         -- Identity columns have no pg_attrdef row but are filled by the
         -- database, so report them as defaulted; seeding must leave them alone.
         coalesce(
           pg_get_expr(d.adbin, d.adrelid),
           case when a.attidentity <> '' then 'generated as identity' end
         ) as default_expr,
         (select array_agg(e.enumlabel::text order by e.enumsortorder)
            from pg_enum e
           where e.enumtypid = coalesce(nullif(t.typelem, 0), a.atttypid)) as enum_values,
         a.attnum as position
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  join pg_type t on t.oid = a.atttypid
  where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  order by c.relname, a.attnum
`;

// Single-column CHECK constraints, to find "must be one of" lists on text columns.
const CHECKS_SQL = `
  select n.nspname as schema, c.relname as table_name, a.attname as column_name,
         pg_get_constraintdef(p.oid) as definition
  from pg_constraint p
  join pg_class c on c.oid = p.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum = p.conkey[1]
  where p.contype = 'c' and n.nspname = 'public' and cardinality(p.conkey) = 1
`;

interface CheckRow {
  schema: string;
  table_name: string;
  column_name: string;
  definition: string;
}

/**
 * The allowed values of a check such as `kind in ('company', 'reader')`, which
 * Postgres stores as `kind = ANY (ARRAY['company'::text, 'reader'::text])`.
 * Anything more complex returns undefined.
 */
export function allowedValuesFromCheck(definition: string): string[] | undefined {
  const text = definition.trim();
  // One comparison only: no AND/OR, one ARRAY list.
  if (!text.startsWith("CHECK") || /\b(AND|OR)\b/.test(text) || !text.includes("= ANY")) {
    return undefined;
  }
  const list = /ARRAY\[([^\]]*)\]/.exec(text)?.[1];
  if (list === undefined) {
    return undefined;
  }
  const values = [...list.matchAll(/'((?:[^']|'')*)'/g)].map((m) => (m[1] ?? "").replace(/''/g, "'"));
  return values.length > 0 ? values : undefined;
}

const PRIMARY_KEYS_SQL = `
  select n.nspname as schema, c.relname as table_name, a.attname as column_name
  from pg_constraint p
  join pg_class c on c.oid = p.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join unnest(p.conkey) as key(attnum) on true
  join pg_attribute a on a.attrelid = c.oid and a.attnum = key.attnum
  where p.contype = 'p' and n.nspname = 'public'
  order by c.relname, a.attnum
`;

// A key over several columns, such as (organization_id, project_id), ties each
// column to its own partner. Only the one that is the other table's id is used.
// When a column has more than one key, the last one read is kept, so the plain
// ones come last.
const FOREIGN_KEYS_SQL = `
  select n.nspname as schema, c.relname as table_name, a.attname as column_name,
         fn.nspname as foreign_schema, fc.relname as foreign_table, fa.attname as foreign_column
  from pg_constraint p
  cross join lateral unnest(p.conkey, p.confkey) as pair(from_column, to_column)
  join pg_class c on c.oid = p.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum = pair.from_column
  join pg_class fc on fc.oid = p.confrelid
  join pg_namespace fn on fn.oid = fc.relnamespace
  join pg_attribute fa on fa.attrelid = fc.oid and fa.attnum = pair.to_column
  where p.contype = 'f' and n.nspname = 'public'
    and (cardinality(p.conkey) = 1 or exists (
      select 1 from pg_constraint k
      where k.contype = 'p' and k.conrelid = fc.oid and k.conkey = array[fa.attnum]
    ))
  order by c.relname, a.attnum, cardinality(p.conkey) desc, p.conname
`;

const POLICIES_SQL = `
  select schemaname as schema, tablename as table_name, policyname as name, cmd as command,
         roles::text as roles, qual as using_expr, with_check
  from pg_policies
  where schemaname = 'public'
  order by tablename, policyname
`;

const BUCKETS_SQL = `
  select id, name, public from storage.buckets order by id
`;

const STORAGE_POLICIES_SQL = `
  select schemaname as schema, tablename as table_name, policyname as name, cmd as command,
         roles::text as roles, qual as using_expr, with_check
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
  order by policyname
`;

const POLICY_COMMANDS = new Set<RlsPolicy["command"]>([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "ALL",
]);

function qualified(schema: string, table: string): string {
  return `${schema}.${table}`;
}

function parseRoles(raw: string | null): string[] | undefined {
  if (raw === null) {
    return undefined;
  }

  const inner = raw.trim().replace(/^\{/, "").replace(/\}$/, "");
  if (inner.length === 0) {
    return [];
  }

  return inner
    .split(",")
    .map((role) => role.trim().replace(/^"(.*)"$/, "$1"))
    .filter((role) => role.length > 0);
}

function toPolicy(row: PolicyRow): RlsPolicy {
  const command = row.command.toUpperCase() as RlsPolicy["command"];
  if (!POLICY_COMMANDS.has(command)) {
    throw new Error(`Unknown policy command "${row.command}" on ${row.schema}.${row.table_name}.`);
  }

  return {
    name: row.name,
    command,
    roles: parseRoles(row.roles),
    using: row.using_expr ?? undefined,
    with_check: row.with_check ?? undefined,
  };
}

/**
 * Reads the shape of the local database: tables, columns, keys, RLS and
 * policies, plus the storage buckets and their object policies. It never reads
 * application rows; every query targets catalog or configuration tables.
 */
export async function introspectDatabase(dbUrl: string): Promise<DatabaseModel> {
  const client = new Client({
    connectionString: dbUrl,
    application_name: "validationroom-discover",
  });
  await client.connect();

  try {
    const tables = await client.query<TableRow>(TABLES_SQL);
    const views = await client.query<ViewModel>(VIEWS_SQL);
    const functions = await client.query<FunctionModel>(FUNCTIONS_SQL);
    const columns = await client.query<ColumnRow>(COLUMNS_SQL);
    const primaryKeys = await client.query<PrimaryKeyRow>(PRIMARY_KEYS_SQL);
    const foreignKeys = await client.query<ForeignKeyRow>(FOREIGN_KEYS_SQL);
    const policies = await client.query<PolicyRow>(POLICIES_SQL);
    const buckets = await client.query<BucketRow>(BUCKETS_SQL);
    const storagePolicies = await client.query<PolicyRow>(STORAGE_POLICIES_SQL);
    const checks = await client.query<CheckRow>(CHECKS_SQL);

    const allowedByColumn = new Map<string, string[]>();
    for (const check of checks.rows) {
      const values = allowedValuesFromCheck(check.definition);
      if (values !== undefined) {
        allowedByColumn.set(
          `${qualified(check.schema, check.table_name)}.${check.column_name}`,
          values,
        );
      }
    }
    for (const column of columns.rows) {
      const allowed = allowedByColumn.get(
        `${qualified(column.schema, column.table_name)}.${column.name}`,
      );
      if (allowed !== undefined && (column.enum_values === null || column.enum_values.length === 0)) {
        column.enum_values = allowed;
      }
    }

    const columnsByTable = new Map<string, ColumnRow[]>();
    for (const column of columns.rows) {
      const key = qualified(column.schema, column.table_name);
      const existing = columnsByTable.get(key) ?? [];
      existing.push(column);
      columnsByTable.set(key, existing);
    }

    const primaryKeysByTable = new Map<string, Set<string>>();
    for (const key of primaryKeys.rows) {
      const table = qualified(key.schema, key.table_name);
      const existing = primaryKeysByTable.get(table) ?? new Set<string>();
      existing.add(key.column_name);
      primaryKeysByTable.set(table, existing);
    }

    const foreignKeysByColumn = new Map<string, ForeignKeyRow>();
    for (const key of foreignKeys.rows) {
      const column = `${qualified(key.schema, key.table_name)}.${key.column_name}`;
      foreignKeysByColumn.set(column, key);
    }

    const policiesByTable = new Map<string, RlsPolicy[]>();
    for (const policy of policies.rows) {
      const table = qualified(policy.schema, policy.table_name);
      const existing = policiesByTable.get(table) ?? [];
      existing.push(toPolicy(policy));
      policiesByTable.set(table, existing);
    }

    const tableModels: TableModel[] = tables.rows.map((table) => {
      const tableName = qualified(table.schema, table.name);
      const keySet = primaryKeysByTable.get(tableName) ?? new Set<string>();

      return {
        schema: table.schema,
        name: table.name,
        rls_enabled: table.rls_enabled,
        columns: (columnsByTable.get(tableName) ?? []).map((column) => {
          const foreignKey = foreignKeysByColumn.get(`${tableName}.${column.name}`);
          return {
            name: column.name,
            data_type: column.data_type,
            nullable: column.nullable,
            ...(column.default_expr === null ? {} : { default: column.default_expr }),
            is_primary_key: keySet.has(column.name),
            ...(column.enum_values === null || column.enum_values.length === 0
              ? {}
              : { enum_values: column.enum_values }),
            ...(foreignKey === undefined
              ? {}
              : {
                  foreign_key: {
                    table: qualified(foreignKey.foreign_schema, foreignKey.foreign_table),
                    column: foreignKey.foreign_column,
                  },
                }),
          };
        }),
        policies: policiesByTable.get(tableName) ?? [],
      };
    });

    const objectPolicies = storagePolicies.rows.map(toPolicy);
    const bucketModels: StorageBucket[] = buckets.rows.map((bucket) => ({
      id: bucket.id,
      name: bucket.name,
      public: bucket.public,
      policies: objectPolicies,
    }));

    const viewModels: ViewModel[] = views.rows.map((view) => ({
      schema: view.schema,
      name: view.name,
      security_invoker: view.security_invoker,
      anon_can_select: view.anon_can_select,
      authenticated_can_select: view.authenticated_can_select,
      base_tables: [...view.base_tables].sort(),
    }));

    const functionModels: FunctionModel[] = functions.rows
      .filter((fn) => fn.anon_can_execute || fn.authenticated_can_execute)
      .map((fn) => ({
        schema: fn.schema,
        name: fn.name,
        security_definer: fn.security_definer,
        anon_can_execute: fn.anon_can_execute,
        authenticated_can_execute: fn.authenticated_can_execute,
      }));

    return {
      tables: tableModels,
      views: viewModels,
      functions: functionModels,
      storage_buckets: bucketModels,
    };
  } finally {
    await client.end();
  }
}
