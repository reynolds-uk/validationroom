/**
 * What ValidationRoom tests, in plain words, for the page at /plugins. Each
 * line names the plugin that does it, and what-it-tests.test.ts checks that
 * every plugin in the registry is here once with its own rule type.
 */
export interface Tested {
  says: string;
  /** The rule type to use in validationroom.yaml. Left out for notes, which have none. */
  rule?: string;
  plugin: string;
  worksOn: "Any app" | "Supabase apps" | "Apps with their own sign-in" | "Any live site";
}

export interface TestedGroup {
  title: string;
  intro: string;
  items: Tested[];
}

export const WHAT_IT_TESTS: TestedGroup[] = [
  {
    title: "What one user can do to another",
    intro: "Two made-up users sign in, and one goes after the other's data.",
    items: [
      {
        says: "Reading, changing or deleting another user's rows in the database, or adding rows in their name.",
        rule: "isolation",
        plugin: "vr/supabase-isolation",
        worksOn: "Supabase apps",
      },
      {
        says: "Reading, changing or deleting a record another user made, through the app's own routes and sign-in.",
        rule: "ownership",
        plugin: "vr/ownership",
        worksOn: "Apps with their own sign-in",
      },
      {
        says: "Asking one of the app's routes for another user's row by its id.",
        rule: "route_isolation",
        plugin: "vr/next-route-isolation",
        worksOn: "Supabase apps",
      },
      {
        says: "Opening another user's private files. A visitor tries too.",
        rule: "storage_private",
        plugin: "vr/supabase-storage",
        worksOn: "Supabase apps",
      },
    ],
  },
  {
    title: "What one team can do to another",
    intro: "For an app where people belong to a company, team or workspace. Each made-up user is put in one of their own.",
    items: [
      {
        says: "Reading, changing, deleting or adding to another team's rows, and someone adding themselves to a team that isn't theirs.",
        rule: "team_isolation",
        plugin: "vr/supabase-teams",
        worksOn: "Supabase apps",
      },
    ],
  },
  {
    title: "What a stranger can reach",
    intro: "The access map shows this without any rules. A rule keeps it that way.",
    items: [
      {
        says: "API routes that should need sign-in and answer without it.",
        rule: "route_auth",
        plugin: "vr/next-route-auth",
        worksOn: "Any app",
      },
      {
        says: "Database tables and views a visitor can read. It can check signed-in users too, for tables only the server should touch.",
        rule: "private",
        plugin: "vr/supabase-anon",
        worksOn: "Supabase apps",
      },
      {
        says: "Private text, which you list, turning up on a page a visitor can open.",
        rule: "private_content",
        plugin: "vr/private-content",
        worksOn: "Any app",
      },
    ],
  },
  {
    title: "Roles and plans",
    intro: "What signed-in users can give themselves, and what each role can reach.",
    items: [
      {
        says: "Users changing their own role, plan, price or credits.",
        rule: "protected_columns",
        plugin: "vr/supabase-protected-columns",
        worksOn: "Supabase apps",
      },
      {
        says: "Whether a role, such as admin, can reach the rows it should.",
        rule: "role_access",
        plugin: "vr/supabase-isolation",
        worksOn: "Supabase apps",
      },
    ],
  },
  {
    title: "Keys and webhooks",
    intro: "Ways in that don't need a user at all.",
    items: [
      {
        says: "Secret keys written into the code or sent to the browser. It reports the kind of key, the file and the line, and never the key.",
        rule: "client_secrets",
        plugin: "vr/client-secrets",
        worksOn: "Any app",
      },
      {
        says: "Webhook routes that accept a made-up event with no signature or a wrong one.",
        rule: "webhook_signature",
        plugin: "vr/webhook-signature",
        worksOn: "Any app",
      },
    ],
  },
  {
    title: "Checks you write",
    intro: "A few lines of YAML, for what only you know about your app.",
    items: [
      {
        says: "One request, as one user, and the answer that counts as a failure.",
        rule: "check",
        plugin: "vr/checks",
        worksOn: "Any app",
      },
      {
        says: "Several steps in order, as one or more users, such as booking the same slot twice.",
        rule: "journey",
        plugin: "vr/journeys",
        worksOn: "Any app",
      },
    ],
  },
  {
    title: "Also included",
    intro: "Useful to have, and apart from who can reach what.",
    items: [
      {
        says: "Notes from Supabase's own database linter. They are advice and never fail a check.",
        plugin: "vr/splinter",
        worksOn: "Supabase apps",
      },
      {
        says: "Whether a site's encryption is up to date, including post-quantum key exchange.",
        rule: "tls",
        plugin: "vr/tls",
        worksOn: "Any live site",
      },
    ],
  },
];

/** What a person could reasonably expect it to test, and it doesn't yet. */
export const NOT_TESTED: string[] = [
  "One team or company against another in an app that doesn't use Supabase. There it tests one user against another.",
  "Database functions, unless you write a check that calls one. It finds and lists them.",
  "Next.js server actions and Supabase edge functions. It finds and lists those too.",
  "Your live site, apart from its encryption. Everything else runs on a local copy.",
];
