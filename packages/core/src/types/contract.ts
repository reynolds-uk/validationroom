/* eslint-disable */
// Generated from spec/contract.schema.json — do not edit by hand.

export type Rule =
  | IsolationRule
  | RoleAccessRule
  | PrivateRule
  | StoragePrivateRule
  | RouteAuthRule
  | RouteIsolationRule;
export type Operation = "select" | "insert" | "update" | "delete";

/**
 * Validates a validationroom.yaml contract file.
 */
export interface Contract {
  /**
   * Schema version.
   */
  version: "0.1";
  app: {
    name: string;
    /**
     * Explicit builder vendor, e.g. 'anthropic'.
     */
    builder?: string;
  };
  personas?: {
    [k: string]: Persona;
  };
  /**
   * @minItems 1
   */
  rules: [Rule, ...Rule[]];
  out_of_scope?: string[];
}
export interface Persona {
  role: "authenticated" | "anon" | "service_role";
  claims?: {
    [k: string]: string;
  };
}
export interface IsolationRule {
  id: string;
  plain?: string;
  type: "isolation";
  table: string;
  owner: string;
  /**
   * @minItems 1
   */
  operations: [Operation, ...Operation[]];
}
export interface RoleAccessRule {
  id: string;
  plain?: string;
  type: "role_access";
  table: string;
  role: string;
  /**
   * @minItems 1
   */
  operations: [Operation, ...Operation[]];
}
export interface PrivateRule {
  id: string;
  plain?: string;
  type: "private";
  /**
   * @minItems 1
   */
  tables: [string, ...string[]];
  /**
   * When true, signed-in test users must not read the rows either: only the server (service role) may.
   */
  signed_in?: boolean;
}
export interface StoragePrivateRule {
  id: string;
  plain?: string;
  type: "storage_private";
  bucket: string;
  owner_path?: string;
}
export interface RouteAuthRule {
  id: string;
  plain?: string;
  type: "route_auth";
  /**
   * @minItems 1
   */
  routes: [string, ...string[]];
}
/**
 * An app route that takes a row id must only return the caller's own row. Test user B calls it with test user A's id.
 */
export interface RouteIsolationRule {
  id: string;
  plain?: string;
  type: "route_isolation";
  /**
   * The table whose row id goes into the route.
   */
  table: string;
  /**
   * Routes as "METHOD /path", with the id written as [id], :id or *.
   *
   * @minItems 1
   */
  routes: [string, ...string[]];
}
