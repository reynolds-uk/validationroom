import type { PluginManifest } from "@validationroom/core/types";

// The first-party registry. GET /api/registry serves this same list. The hosted
// index (validationroom/registry) is not deployed in v0.1, so this typed module
// is the source of truth.
export type RegistryEntry = {
  kind: "probe" | "advisory";
  id: string;
  version: string;
  description: string;
  /** False for a plugin from outside the ValidationRoom org. */
  firstParty: boolean;
  /** "planned" when the plugin is listed but not built yet. Defaults to available. */
  status?: "available" | "planned";
  npm?: string;
  handles?: PluginManifest["handles"];
  permissions?: PluginManifest["permissions"];
};

export const firstPartyRegistry: RegistryEntry[] = [
  {
    kind: "probe",
    id: "vr/supabase-isolation",
    version: "0.1.0",
    firstParty: true,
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
    firstParty: true,
    handles: ["private"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description: "Checks what the anonymous key can read through PostgREST.",
    npm: "@validationroom/plugin-supabase-anon",
  },
  {
    kind: "probe",
    id: "vr/supabase-storage",
    version: "0.1.0",
    firstParty: true,
    handles: ["storage_private"],
    permissions: { targets: ["supabase-storage"], needsServiceRole: false },
    description: "Checks cross-persona and anonymous access to Storage objects.",
    npm: "@validationroom/plugin-supabase-storage",
  },
  {
    kind: "probe",
    id: "vr/next-route-auth",
    version: "0.1.0",
    firstParty: true,
    handles: ["route_auth"],
    permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },
    description: "Calls API routes as an anonymous visitor and as each test persona.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "probe",
    id: "vr/next-route-isolation",
    version: "0.1.0",
    firstParty: true,
    handles: ["route_isolation"],
    permissions: { targets: ["app-http"], needsServiceRole: false },
    description:
      "Calls an app route that takes a row id as one test user with another user's id, after checking the owner can read it.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "advisory",
    id: "vr/splinter",
    version: "0.1.0",
    firstParty: true,
    npm: "@validationroom/plugin-splinter",
    description:
      "Wraps Supabase's splinter lints and reports their findings as advisory notes. It cannot set an outcome.",
  },
];

/**
 * The example plugin from `examples/plugin-hello`, listed as a third-party
 * entry. It shows what a submitted entry looks like; it is not published.
 */
export const exampleRegistry: RegistryEntry[] = [
  {
    kind: "probe",
    id: "example/hello",
    version: "0.1.0",
    firstParty: false,
    handles: ["private"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description:
      "The example plugin from examples/plugin-hello: an anonymous read check for private tables.",
    npm: "@example/vr-plugin-hello",
  },
];

/** Everything the registry serves: first-party plugins and the example. */
export const registry: RegistryEntry[] = [...firstPartyRegistry, ...exampleRegistry];

/** The JSON shape served by GET /api/registry. */
export function registryDocument(): { version: string; plugins: RegistryEntry[] } {
  return { version: "0.1", plugins: registry };
}
