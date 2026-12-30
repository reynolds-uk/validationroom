/* eslint-disable */
// Generated from spec/plugin-manifest.schema.json — do not edit by hand.

/**
 * Validates a ValidationRoom plugin manifest.
 */
export interface PluginManifest {
  /**
   * Plugin id in 'namespace/name' format, e.g. 'vr/supabase-isolation'.
   */
  id: string;
  version: string;
  /**
   * @minItems 1
   */
  handles: [
    (
      | "isolation"
      | "team_isolation"
      | "role_access"
      | "private"
      | "storage_private"
      | "route_auth"
      | "route_isolation"
      | "protected_columns"
      | "check"
      | "journey"
      | "tls"
      | "client_secrets"
      | "webhook_signature"
      | "private_content"
      | "ownership"
    ),
    ...(
      | "isolation"
      | "team_isolation"
      | "role_access"
      | "private"
      | "storage_private"
      | "route_auth"
      | "route_isolation"
      | "protected_columns"
      | "check"
      | "journey"
      | "tls"
      | "client_secrets"
      | "webhook_signature"
      | "private_content"
      | "ownership"
    )[]
  ];
  permissions: {
    targets: ("supabase-rest" | "supabase-storage" | "app-http" | "public-tls" | "app-files")[];
    needsServiceRole: boolean;
  };
  description?: string;
  npm?: string;
  digest?: string;
}
