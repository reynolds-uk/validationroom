/* eslint-disable */
// Generated from spec/app-model.schema.json — do not edit by hand.

/**
 * The discovered app model: tables, columns, RLS policies, storage buckets, auth settings and Next.js API routes.
 */
export interface AppModel {
  tables: TableModel[];
  storage_buckets: StorageBucket[];
  auth: AuthSettings;
  api_routes: ApiRoute[];
}
export interface TableModel {
  schema: string;
  name: string;
  columns: ColumnModel[];
  rls_enabled: boolean;
  policies: RlsPolicy[];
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
}
