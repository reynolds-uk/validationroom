/* eslint-disable */
// Generated from spec/contract.schema.json — do not edit by hand.

export type Rule =
  | IsolationRule
  | TeamIsolationRule
  | RoleAccessRule
  | PrivateRule
  | StoragePrivateRule
  | RouteAuthRule
  | RouteIsolationRule
  | ProtectedColumnsRule
  | CheckRule
  | JourneyRule
  | TlsRule
  | ClientSecretsRule
  | WebhookSignatureRule
  | PrivateContentRule
  | OwnershipRule;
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
    /**
     * The production URL, as you declare it. ValidationRoom never tests it.
     */
    url?: string;
    /**
     * Who is responsible for the app, e.g. a team name.
     */
    owner?: string;
    /**
     * Whether more than one person signs in to the app. With "one", rules about one user reaching another's data are not applicable, because there is nobody else's data to reach.
     */
    users?: "one" | "many";
    /**
     * The kind of data the app holds.
     */
    data?: "none" | "internal" | "personal" | "sensitive";
    /**
     * What the owner says the app is for, in their own words. Rules are drafted from it; it is never a test on its own.
     */
    intent?: AppIntent;
  };
  /**
   * The app's routes as the owner says they are. A route listed under public is never tested as one a signed-out visitor must be refused. A route listed under private is tested, even when the scan of the code missed it.
   */
  routes?: {
    /**
     * Routes a visitor who isn't signed in may use, written "METHOD /path".
     */
    public?: string[];
    /**
     * Routes only a signed-in user may use, written "METHOD /path".
     */
    private?: string[];
  };
  /**
   * How to sign in to an app that has its own sign-in and no Supabase project. ValidationRoom signs in two test users through these requests, making them first when sign_up is given, and keeps the session each one gets: a cookie, a token, or both. Used by ownership rules. The two users, or their sessions, can also be supplied through settings; see the docs.
   */
  auth?: {
    /**
     * The request that makes an account, written "POST /path". Leave it out when sign_in makes the account too.
     */
    sign_up?: string;
    /**
     * The request that signs in, written "POST /path". Leave it out only when the two sessions are supplied through settings.
     */
    sign_in?: string;
    /**
     * Where the session token is in the sign-in response, as a path of field names with dots, such as "data.token". It is then sent as "Authorization: Bearer". Left out, the usual places are looked in.
     */
    token?: string;
    /**
     * The names of the JSON body fields for the email address and the password. Both default to their own name.
     */
    fields?: {
      email?: string;
      password?: string;
    };
    /**
     * Other JSON body fields the requests need, such as a name. Sent with both requests.
     */
    extra?: {
      [k: string]: unknown;
    };
  };
  personas?: {
    [k: string]: Persona;
  };
  /**
   * @minItems 1
   */
  rules: [Rule, ...Rule[]];
  out_of_scope?: string[];
  /**
   * When a run counts as a pass for CI. The receipt records the evidence; the policy is your decision about it.
   */
  policy?: {
    /**
     * Fail when any rule couldn't be tested. Default false.
     */
    fail_on_not_tested?: boolean;
    /**
     * The share of discovered tables that must have a rule, from 0 to 1. Default 0.
     */
    min_coverage?: number;
  };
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
/**
 * People in one team, company or workspace can't reach another's rows. Two test users are put in a team each, and each goes after the other's.
 */
export interface TeamIsolationRule {
  id: string;
  plain?: string;
  type: "team_isolation";
  /**
   * The table whose rows belong to a team, e.g. public.projects.
   */
  table: string;
  /**
   * The column that leads to the team: organization_id, say, or project_id when the project has the organization_id. On the teams table itself, its id.
   */
  team: string;
  /**
   * The table that says who is in which team, e.g. public.organization_members, or public.profiles when each user has one team.
   */
  members: string;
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
/**
 * Users must not change these columns on rows they own, such as their own role, plan, price or credits. A signed-in test user tries to set each column on their own row.
 */
export interface ProtectedColumnsRule {
  id: string;
  plain?: string;
  type: "protected_columns";
  /**
   * The table, e.g. public.profiles.
   */
  table: string;
  /**
   * The column that ties a row to its user, e.g. user_id, or id on a profiles table.
   */
  owner: string;
  /**
   * The columns a user must not change on their own rows.
   *
   * @minItems 1
   */
  columns: [string, ...string[]];
  /**
   * Optional. The value to try for a column, e.g. { "role": "admin" }. Without one, ValidationRoom picks a different allowed value: another enum or check-constraint value, the opposite boolean, or a larger number.
   */
  values?: {
    [k: string]: unknown;
  };
}
/**
 * A check written in YAML: one request as one test user, and when it counts as a failure. See docs/checks.md.
 */
export interface CheckRule {
  id: string;
  plain?: string;
  type: "check";
  /**
   * A table to seed, so {vr_a.id} and {vr_b.id} point at rows.
   */
  table?: string;
  /**
   * The JSON body sent with POST, PATCH or PUT. Defaults to an empty object. A PATCH to Supabase needs one: PostgREST does nothing with an empty body.
   */
  body?: {
    [k: string]: unknown;
  };
  /**
   * The test user who makes the request.
   */
  as: "vr_a" | "vr_b" | "vr_admin" | "anon";
  /**
   * "METHOD /path" on the app, or "METHOD supabase:/rest/v1/<table>?<query>".
   */
  request: string;
  fail_if: {
    /**
     * When the response status counts as a failure: an exact code (403), a class (2xx), a list ("401, 403"), or "not" before any of these to fail on every other status ("not 401, 403").
     */
    status?: string | number;
    contains_marker_of?: "vr_a" | "vr_b" | "vr_admin";
  };
}
/**
 * A check in several steps, run in order as one or more test users, with values carried from one step to the next. Steps with expect set the journey up; steps with fail_if are what's being tested. See docs/checks.md.
 */
export interface JourneyRule {
  id: string;
  plain?: string;
  type: "journey";
  /**
   * A table to seed, so {vr_a.id} and {vr_b.id} point at rows.
   */
  table?: string;
  /**
   * @minItems 1
   * @maxItems 20
   */
  steps: [JourneyStep, ...JourneyStep[]];
}
export interface JourneyStep {
  as: "vr_a" | "vr_b" | "vr_admin" | "anon";
  /**
   * "METHOD /path" on the app, or "METHOD supabase:/rest/v1/<table>?<query>". {name} puts in a value saved by an earlier step, {vr_a.id} a seeded row id.
   */
  request: string;
  /**
   * The JSON body. Strings can hold {name}, {vr_a.id} and {marker} (a test marker for this user, so the row is recognised as test data).
   */
  body?: {
    [k: string]: unknown;
  };
  /**
   * Values to keep for later steps: name to field in the response (the first row of a list), such as { booking: id }.
   */
  save?: {
    [k: string]: string;
  };
  expect?: StepCondition;
  fail_if?: StepCondition;
}
export interface StepCondition {
  /**
   * An exact code (403), a class (2xx), a list ("401, 403"), or "not" before any of these.
   */
  status?: string | number;
  contains_marker_of?: "vr_a" | "vr_b" | "vr_admin";
  /**
   * Fields and values the response (or any row in it) has, such as { status: refunded }.
   */
  body_has?: {
    [k: string]: unknown;
  };
  /**
   * The response holds more than this many rows.
   */
  rows_more_than?: number;
}
/**
 * How the app's public HTTPS endpoint negotiates encryption. Checked with passive handshakes only, the same a browser makes.
 */
export interface TlsRule {
  id: string;
  plain?: string;
  type: "tls";
  /**
   * The HTTPS URL to check. Defaults to app.url.
   */
  url?: string;
  /**
   * What the endpoint must do. Defaults to tls13 and no_legacy_protocols. Add pq_key_exchange to require post-quantum key exchange.
   */
  require?: ("pq_key_exchange" | "tls13" | "no_legacy_protocols")[];
}
/**
 * No secret key is written into the app's code or reaches the browser. Checked by reading the app's built browser bundle, when there is one, and the source files git tracks, on this machine.
 */
export interface ClientSecretsRule {
  id: string;
  plain?: string;
  type: "client_secrets";
}

/**
 * A webhook route refuses a request with no signature or a wrong one. Checked by sending both to the local app as an anonymous caller.
 */
export interface WebhookSignatureRule {
  id: string;
  plain?: string;
  type: "webhook_signature";
  /**
   * Routes written as "METHOD /path", such as "POST /api/webhooks/stripe".
   *
   * @minItems 1
   */
  routes: [string, ...string[]];
}

/**
 * A page or route must not show private content to a visitor who isn't signed in. Checked by fetching each route as an anonymous caller and looking for the strings you list.
 */
export interface PrivateContentRule {
  id: string;
  plain?: string;
  type: "private_content";
  /**
   * Routes written as "METHOD /path", such as "GET /dashboard".
   *
   * @minItems 1
   */
  routes: [string, ...string[]];
  /**
   * Text that must not appear in the response. Without Supabase, give made-up text you know is private test data. With Supabase, "marker:<table>" means the made-up marker the seed step wrote into that table.
   *
   * @minItems 1
   */
  must_not_contain: [string, ...string[]];
}

/**
 * A record one user makes through the app can't be read, changed or deleted by another user. Two made-up test users sign in through the app's own sign-in (the auth: block). The first makes a record holding a marker; the second then tries to read, change and delete it. For an app with no Supabase project.
 */
export interface OwnershipRule {
  id: string;
  plain?: string;
  type: "ownership";
  /**
   * The request that makes a record, written "POST /path".
   */
  create: string;
  /**
   * The JSON body for create. Put "{marker}" where made-up text can go: it is replaced with a marker the run then looks for.
   */
  body: {
    [k: string]: unknown;
  };
  /**
   * Where the new record's id is in the create response, as a path of field names with dots, such as "id" or "data.id". Left out, "id" is looked for at the top and then one level down.
   */
  record_id?: string;
  /**
   * The request that reads one record, written "GET /path/{id}".
   */
  read: string;
  /**
   * The request that changes one record, written "PATCH /path/{id}". It is sent with the same body and a second marker.
   */
  change?: string;
  /**
   * The request that deletes one record, written "DELETE /path/{id}".
   */
  delete?: string;
}

/**
 * What the owner says the app is for, in their own words.
 */
export interface AppIntent {
  /**
   * What the app is for.
   */
  purpose?: string;
  /**
   * Who uses it, and the kinds of user it has.
   */
  users?: string;
  /**
   * Things that must never happen, one per item.
   *
   * @maxItems 20
   */
  never?: string[];
}
