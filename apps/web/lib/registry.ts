import type { PluginManifest } from "@validationroom/core/types";

// The first-party registry. GET /api/registry serves this same list, and the
// plugins page shows it. A test checks it against the plugins the CLI runs, so
// an id, version, rule type or target can't drift. A hosted index for
// third-party plugins isn't built yet.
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
    version: "0.3.0",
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
    version: "0.3.0",
    firstParty: true,
    handles: ["private"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description:
      "Checks what anonymous visitors can read through PostgREST, and with signed_in: true what signed-in users can read, for tables only the server should touch. A rule can name a view as well as a table.",
    npm: "@validationroom/plugin-supabase-anon",
  },
  {
    kind: "probe",
    id: "vr/supabase-storage",
    version: "0.1.1",
    firstParty: true,
    handles: ["storage_private"],
    permissions: { targets: ["supabase-storage"], needsServiceRole: false },
    description: "Checks cross-persona and anonymous access to Storage objects.",
    npm: "@validationroom/plugin-supabase-storage",
  },
  {
    kind: "probe",
    id: "vr/next-route-auth",
    version: "0.2.0",
    firstParty: true,
    handles: ["route_auth"],
    permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },
    description: "Calls API routes as an anonymous visitor and as each test persona.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "probe",
    id: "vr/private-content",
    version: "0.1.0",
    firstParty: true,
    handles: ["private_content"],
    permissions: { targets: ["app-http"], needsServiceRole: false },
    description:
      "Fetches each route as a visitor who isn't signed in and looks for text you list as private. Finding any of it is a failure; the text itself is never kept.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "probe",
    id: "vr/ownership",
    version: "0.1.0",
    firstParty: true,
    handles: ["ownership"],
    permissions: { targets: ["app-http"], needsServiceRole: false },
    description:
      "For an app with its own sign-in: one made-up user makes a record through the app, and a second tries to read, change and delete it. What the first user sees afterwards decides the result.",
    npm: "@validationroom/plugin-next-route-auth",
  },
  {
    kind: "probe",
    id: "vr/webhook-signature",
    version: "0.1.0",
    firstParty: true,
    handles: ["webhook_signature"],
    permissions: { targets: ["app-http"], needsServiceRole: false },
    description:
      "Sends a webhook route a made-up event with no signature, then with signature headers that can't verify (Stripe, GitHub, Svix and Standard Webhooks shapes). The route should refuse both.",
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
    kind: "probe",
    id: "vr/supabase-protected-columns",
    version: "0.1.0",
    firstParty: true,
    handles: ["protected_columns"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    description:
      "Signs in as a test user and tries to change protected columns on that user's own row, such as their role, plan, price or credits. Fails only when the new value is read back.",
    npm: "@validationroom/plugin-supabase-isolation",
  },
  {
    kind: "probe",
    id: "vr/checks",
    version: "0.3.0",
    firstParty: true,
    handles: ["check"],
    permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },
    description:
      "Runs checks written in YAML: one request as one test user, and the response that counts as a failure. Built into the CLI. See docs/checks.md.",
    npm: "@validationroom/core",
  },
  {
    kind: "probe",
    id: "vr/journeys",
    version: "0.1.0",
    firstParty: true,
    handles: ["journey"],
    permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },
    description:
      "Runs journeys written in YAML: several steps in order as one or more test users, with values carried between steps, for rules that take more than one request, such as a slot that can't be booked twice. Built into the CLI. See docs/checks.md.",
    npm: "@validationroom/core",
  },
  {
    kind: "probe",
    id: "vr/tls",
    version: "0.1.0",
    firstParty: true,
    handles: ["tls"],
    permissions: { targets: ["public-tls"], needsServiceRole: false },
    description:
      "Post-quantum readiness: checks that the app's public HTTPS address uses TLS 1.3, refuses TLS 1.0 and 1.1, and offers post-quantum key exchange (X25519MLKEM768). Passive handshakes only, the same a browser makes. Built into the CLI; the free checker at /pqc runs the same test.",
    npm: "@validationroom/core",
  },
  {
    kind: "probe",
    id: "vr/client-secrets",
    version: "0.3.0",
    firstParty: true,
    handles: ["client_secrets"],
    permissions: { targets: ["app-files", "app-http"], needsServiceRole: false },
    description:
      "Reads the app's built browser bundle, when there is one, the scripts the running app's front page loads (up to 40 files and 5 MB, from the app itself), and the source files git tracks for secret keys: a Supabase service-role or secret key, live Stripe keys, AI and cloud keys, and browser-prefixed variables named as secrets. A key written into the code fails wherever it is. Reports the kind of key, the file and the line, never the value. Built into the CLI.",
    npm: "@validationroom/core",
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
