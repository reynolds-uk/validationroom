import type { PluginManifest } from "@validationroom/core/types";

// Placeholder registry data for the site. M6 serves the live index from /api/registry.
// Probe entries match the plugin manifest schema. The advisory plugin has no manifest fields
// beyond id and version, because it cannot set an outcome.
export type RegistryEntry = {
  kind: "probe" | "advisory";
  id: string;
  version: string;
  description: string;
  npm?: string;
  handles?: PluginManifest["handles"];
  permissions?: PluginManifest["permissions"];
};

export const placeholderRegistry: RegistryEntry[] = [
  {
    kind: "probe",
    id: "vr/supabase-isolation",
    version: "0.1.0",
    handles: ["isolation", "role_access"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description:
      "Tries cross-persona reads, writes and deletes through PostgREST, and checks role-based access.",
    npm: "@validationroom/plugin-supabase-isolation",
  },
  {
    kind: "probe",
    id: "vr/supabase-anon",
    version: "0.1.0",
    handles: ["private"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description: "Checks what the anonymous key can read through PostgREST.",
    npm: "@validationroom/plugin-supabase-anon",
  },
  {
    kind: "probe",
    id: "vr/supabase-storage",
    version: "0.1.0",
    handles: ["storage_private"],
    permissions: { targets: ["supabase-storage"], needsServiceRole: false },
    description: "Checks cross-persona and anonymous access to Storage objects.",
    npm: "@validationroom/plugin-supabase-storage",
  },
  {
    kind: "probe",
    id: "vr/next-route-auth",
    version: "0.1.0",
    handles: ["route_auth"],
    permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },
    description: "Calls API routes as an anonymous visitor and as each test persona.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "advisory",
    id: "vr/splinter",
    version: "0.1.0",
    description:
      "Wraps Supabase's splinter lints and reports their findings as advisory notes. It cannot set an outcome.",
  },
];
