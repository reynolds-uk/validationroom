/* eslint-disable */
// Generated from spec/app-model.schema.json — do not edit by hand.

/**
 * The discovered app model: tables, columns, RLS policies, storage buckets, auth settings and Next.js API routes.
 */
export interface AppModel {
  tables: TableModel[];
  /**
   * Views and materialised views in the public schema.
   */
  views?: ViewModel[];
  /**
   * Functions in the public schema that Supabase's API can call for a visitor or a signed-in user.
   */
  functions?: FunctionModel[];
  storage_buckets: StorageBucket[];
  auth: AuthSettings;
/**
   * TanStack Start server functions found in the source. Each is called at /_serverFn/<id>, with an id made at build time.
   */
  server_functions?: ServerFunction[];
    api_routes: ApiRoute[];
}
export interface TableModel {
  schema: string;
  name: string;
  columns: ColumnModel[];
  rls_enabled: boolean;
  policies: RlsPolicy[];
}
export interface ViewModel {
  schema: string;
  name: string;
  /**
   * True when the view runs with the caller's rights, so the tables' row level security applies. False for a plain view (it runs as its owner and skips row level security) and for a materialised view.
   */
  security_invoker: boolean;
  /**
   * The anon role may select from the view.
   */
  anon_can_select: boolean;
  /**
   * The authenticated role may select from the view.
   */
  authenticated_can_select: boolean;
  /**
   * The tables the view reads directly, as schema.table.
   */
  base_tables: string[];
}
export interface FunctionModel {
  schema: string;
  name: string;
  /**
   * True when the function runs with its owner's rights.
   */
  security_definer: boolean;
  anon_can_execute: boolean;
  authenticated_can_execute: boolean;
}
export interface ServerFunction {
  name: string;
  method: "GET" | "POST";
  file: string;
}
export interface ColumnModel {
  name: string;
  data_type: string;
  nullable: boolean;
  default?: string;
  is_primary_key?: boolean;
  /**
   * The labels of an enum column's type, in order.
   */
  enum_values?: string[];
  foreign_key?: {
    table: string;
    column: string;
  };
}
export interface RlsPolicy {
  name: string;
  command: "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "ALL";
  roles?: string[];
  using?: string;
  with_check?: string;
}
export interface StorageBucket {
  id: string;
  name: string;
  public: boolean;
  policies?: RlsPolicy[];
}
export interface AuthSettings {
  anon_key_enabled: boolean;
  providers?: string[];
}
export interface ApiRoute {
  path: string;
  methods: ("GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS")[];
  file?: string;
  /**
   * Set when the route was found by reading calls such as app.get("/path") in the source, so the list may be incomplete. Left out for routes read from route files.
   */
  confidence?: "pattern";
}
