import { inspectTls, type TlsFacts } from "./tls.js";
import { assertLoopbackUrl, stripTrailingSlashes } from "./loopback.js";
import type { RowRepair } from "./seed/repair.js";

/** Raised when a probe tries to call a host outside the app's own origin. */
export class ScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScopeError";
  }
}

export interface PersonaSession {
  name: string;
  userId: string;
  accessToken?: string;
}

/** A row the seed step created. Ids of synthetic rows only; nothing secret. */
export interface SeededRowRef {
  table: string;
  column: string;
  value: string;
  persona?: string;
}

export interface ProbeContextOptions {
  /** Left out when the app has no Supabase project. Every Supabase call then fails with a plain message. */
  supabaseUrl?: string;
  anonKey?: string;
  appUrl: string;
  personas: PersonaSession[];
  seeded?: SeededRowRef[];
  /** Puts back what a probe changed, so one broken rule can't spoil the next one's test. */
  repair?: RowRepair;
  /** Public hosts that tls rules name. Passive TLS handshakes may go to these only. */
  tlsHosts?: string[];
  /**
   * When set, no request goes to the app, and each probe that tried says this
   * instead. Used when the app's own settings point it at a database that isn't
   * local, so a request through the app could change real data.
   */
  appBlocked?: string;
  /**
   * The content type to upload with, by bucket, for buckets that only accept
   * some types (images only, say). Others get text/plain.
   */
  uploadContentTypes?: Record<string, string>;
  /** The app's folder on this machine, for checks that read its files. */
  appDir?: string;
  /**
   * Sessions the app itself gave to test users, for an app with no Supabase
   * project. The app client can then act as each one by its cookie.
   */
  appSessions?: { name: string; cookie: string; token?: string }[];
  fetchImpl?: typeof fetch;
}

/** Read access to the app's own files on this machine. */
export interface AppFiles {
  readonly appDir: string;
}

/** Passive TLS inspection, limited to the hosts the contract names. */
export interface TlsInspector {
  inspect(host: string): Promise<TlsFacts>;
}

export interface RestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: string;
  body?: unknown;
  prefer?: string;
}

export interface RestResult {
  status: number;
  body: unknown;
}

export interface StorageClient {
  download(bucket: string, path: string): Promise<{ status: number; body: string }>;
  /** Downloads through the public object route, with no session and no anon key. */
  downloadPublic(bucket: string, path: string): Promise<{ status: number; body: string }>;
  list(bucket: string, prefix?: string): Promise<RestResult>;
  upload(bucket: string, path: string, body: string): Promise<RestResult>;
  remove(bucket: string, path: string): Promise<RestResult>;
}

export interface PersonaClient {
  readonly name: string;
  readonly userId: string;
  readonly role: "authenticated" | "anon";
  rest(table: string, options?: RestOptions): Promise<RestResult>;
  readonly storage: StorageClient;
}

export interface HttpRequest {
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface ScopedHttpClient {
  readonly baseUrl: string;
  /** Builds a client that sends the named persona's session. "anon" sends none. */
  as(persona: string): ScopedHttpClient;
  request(input: HttpRequest): Promise<HttpResponse>;
}

/**
 * What a probe plugin receives. Persona clients carry their own session; the
 * keys and tokens live in closures and are not readable properties.
 */
export interface ProbeContext {
  readonly personas: Record<string, PersonaClient>;
  readonly anon: PersonaClient;
  readonly http: ScopedHttpClient;
  /** The rows the seed step created, so a plugin can target one without reading it first. */
  readonly seeded?: readonly SeededRowRef[];
  /** Puts back this run's own rows after a probe got through. It reads nothing for the plugin. */
  readonly repair?: RowRepair;
  readonly tls?: TlsInspector;
  readonly files?: AppFiles;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function createStorageClient(
  supabaseUrl: string,
  anonKey: string,
  accessToken: string | undefined,
  fetchImpl: typeof fetch,
  contentTypes: Record<string, string> = {},
): StorageClient {
  const headers: Record<string, string> = { apikey: anonKey };
  if (accessToken !== undefined) {
    headers["Authorization"] = `Bearer ${accessToken}`;
  }

  const objectUrl = (bucket: string, path: string, publicPath: boolean): string =>
    new URL(
      `/storage/v1/object/${publicPath ? "public/" : ""}${encodeURIComponent(bucket)}/${path
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`,
      supabaseUrl,
    ).toString();

  return {
    async download(bucket, path) {
      const response = await fetchImpl(objectUrl(bucket, path, false), {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      return { status: response.status, body: await response.text() };
    },

    async downloadPublic(bucket, path) {
      const response = await fetchImpl(objectUrl(bucket, path, true), {
        method: "GET",
        signal: AbortSignal.timeout(10_000),
      });
      return { status: response.status, body: await response.text() };
    },

    async list(bucket, prefix = "") {
      const url = new URL(`/storage/v1/object/list/${encodeURIComponent(bucket)}`, supabaseUrl);
      const response = await fetchImpl(url.toString(), {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ prefix, limit: 100 }),
        signal: AbortSignal.timeout(10_000),
      });
      return { status: response.status, body: await readBody(response) };
    },

    async upload(bucket, path, body) {
      const response = await fetchImpl(objectUrl(bucket, path, false), {
        method: "POST",
        headers: { ...headers, "Content-Type": contentTypes[bucket] ?? "text/plain; charset=utf-8" },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      return { status: response.status, body: await readBody(response) };
    },

    async remove(bucket, path) {
      const response = await fetchImpl(objectUrl(bucket, path, false), {
        method: "DELETE",
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      return { status: response.status, body: await readBody(response) };
    },
  };
}

function createPersonaClient(
  supabaseUrl: string,
  anonKey: string,
  fetchImpl: typeof fetch,
  session: PersonaSession & { role: PersonaClient["role"] },
  contentTypes: Record<string, string> = {},
): PersonaClient {
  if (session.role === "authenticated" && session.accessToken === undefined) {
    throw new Error(`Persona "${session.name}" has no session token.`);
  }

  const headers: Record<string, string> = { apikey: anonKey };
  if (session.accessToken !== undefined) {
    headers["Authorization"] = `Bearer ${session.accessToken}`;
  }

  return {
    name: session.name,
    userId: session.userId,
    role: session.role,

    async rest(table, options = {}) {
      // Each part is encoded on its own, so "rpc/<function>" reaches PostgREST as a path.
      const url = new URL(`/rest/v1/${table.split("/").map(encodeURIComponent).join("/")}`, supabaseUrl);
      if (options.query !== undefined && options.query.length > 0) {
        url.search = options.query;
      }

      const requestHeaders: Record<string, string> = { ...headers };
      if (options.body !== undefined) {
        requestHeaders["Content-Type"] = "application/json";
      }
      if (options.prefer !== undefined) {
        requestHeaders["Prefer"] = options.prefer;
      }

      const response = await fetchImpl(url.toString(), {
        method: options.method ?? "GET",
        headers: requestHeaders,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(10_000),
      });

      return { status: response.status, body: await readBody(response) };
    },

    storage: createStorageClient(supabaseUrl, anonKey, session.accessToken, fetchImpl, contentTypes),
  };
}

interface HttpScope {
  authorization?: string;
  cookie?: string;
}

/** What the app client needs to act as a persona: a Bearer token and the same session as a cookie. */
interface HttpSession {
  token: string;
  cookie: string;
}

const COOKIE_CHUNK = 3180;

/**
 * The session cookie @supabase/ssr reads (`sb-<ref>-auth-token`, the session
 * JSON as `base64-<base64url>`, split into `.0`, `.1`… chunks when long), so
 * an app that reads the cookie rather than a Bearer header also sees a
 * signed-in user. The ref is the first label of the Supabase host, as
 * supabase-js derives it ("127" for 127.0.0.1).
 */
export function supabaseSessionCookie(
  supabaseUrl: string,
  accessToken: string,
  userId: string,
): string {
  const ref = new URL(supabaseUrl).hostname.split(".")[0] ?? "local";
  const name = `sb-${ref}-auth-token`;
  let expiresAt = Math.floor(Date.now() / 1000) + 3600;
  try {
    const payload = JSON.parse(
      Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf-8"),
    ) as { exp?: unknown };
    if (typeof payload.exp === "number") {
      expiresAt = payload.exp;
    }
  } catch {
    // Keep the default expiry.
  }
  const session = {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: Math.max(60, expiresAt - Math.floor(Date.now() / 1000)),
    expires_at: expiresAt,
    refresh_token: "validationroom-test-session",
    user: { id: userId, aud: "authenticated", role: "authenticated" },
  };
  const value = `base64-${Buffer.from(JSON.stringify(session), "utf-8").toString("base64url")}`;
  if (value.length <= COOKIE_CHUNK) {
    return `${name}=${value}`;
  }
  const parts: string[] = [];
  for (let index = 0; index * COOKIE_CHUNK < value.length; index += 1) {
    parts.push(`${name}.${index}=${value.slice(index * COOKIE_CHUNK, (index + 1) * COOKIE_CHUNK)}`);
  }
  return parts.join("; ");
}

function createHttpClient(
  baseUrl: string,
  fetchImpl: typeof fetch,
  tokens: ReadonlyMap<string, HttpSession>,
  scope: HttpScope = {},
  blocked?: string,
): ScopedHttpClient {
  const base = new URL(baseUrl);
  const origin = base.origin;

  return {
    baseUrl: base.toString(),

    as(persona) {
      if (persona === "anon") {
        return createHttpClient(baseUrl, fetchImpl, tokens, {}, blocked);
      }

      const session = tokens.get(persona);
      if (session === undefined) {
        throw new ScopeError(`No persona named "${persona}" can call the app.`);
      }

      return createHttpClient(
        baseUrl,
        fetchImpl,
        tokens,
        {
          // A session the app gave may have a cookie, a token, or both.
          ...(session.token.length === 0 ? {} : { authorization: `Bearer ${session.token}` }),
          ...(session.cookie.length === 0 ? {} : { cookie: session.cookie }),
        },
        blocked,
      );
    },

    async request(input) {
      if (blocked !== undefined) {
        throw new Error(blocked);
      }
      const target = new URL(input.path, base);
      if (target.origin !== origin) {
        throw new ScopeError(
          `Refusing to call ${target.origin}: this run may only call the app at ${origin}.`,
        );
      }

      const headers: Record<string, string> = { ...input.headers };
      if (scope.authorization !== undefined) {
        headers["Authorization"] = scope.authorization;
      }
      if (scope.cookie !== undefined) {
        headers["Cookie"] =
          headers["Cookie"] === undefined ? scope.cookie : `${headers["Cookie"]}; ${scope.cookie}`;
      }

      const response = await fetchImpl(target.toString(), {
        method: input.method ?? "GET",
        headers,
        ...(input.body === undefined ? {} : { body: input.body }),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });

      return {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body: await response.text(),
      };
    },
  };
}

/**
 * Builds the probe context: one pre-authenticated client per persona, an anon
 * client, and an HTTP client that can only reach the app's own origin.
 */
function createTlsInspector(hosts: string[], inspect = inspectTls): TlsInspector {
  const allowed = new Set(hosts.map((host) => host.toLowerCase()));
  return {
    async inspect(host) {
      if (!allowed.has(host.toLowerCase())) {
        throw new ScopeError(`Refusing a TLS handshake with ${host}: the contract doesn't name it.`);
      }
      return inspect(host);
    },
  };
}

const NO_SUPABASE = "This app has no Supabase project, so there is no database to call.";

/** The anon client for an app with no Supabase project. It reaches nothing. */
function createUnavailablePersonaClient(): PersonaClient {
  const refuse = (): Promise<never> => Promise.reject(new ScopeError(NO_SUPABASE));
  return {
    name: "anon",
    userId: "",
    role: "anon",
    rest: refuse,
    storage: {
      download: refuse,
      downloadPublic: refuse,
      list: refuse,
      upload: refuse,
      remove: refuse,
    },
  };
}

export function createProbeContext(options: ProbeContextOptions): ProbeContext {
  assertLoopbackUrl(options.appUrl, "app URL");

  if (options.supabaseUrl === undefined || options.anonKey === undefined) {
    const fetchImpl = options.fetchImpl ?? fetch;
    const appSessions = new Map<string, HttpSession>(
      (options.appSessions ?? []).map((session) => [
        session.name,
        { token: session.token ?? "", cookie: session.cookie },
      ]),
    );
    return {
      personas: {},
      anon: createUnavailablePersonaClient(),
      http: createHttpClient(options.appUrl, fetchImpl, appSessions, {}, options.appBlocked),
      ...(options.tlsHosts === undefined || options.tlsHosts.length === 0
        ? {}
        : { tls: createTlsInspector(options.tlsHosts) }),
      ...(options.appDir === undefined ? {} : { files: { appDir: options.appDir } }),
    };
  }

  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");

  const supabaseUrl = stripTrailingSlashes(options.supabaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  const personas: Record<string, PersonaClient> = {};
  const tokens = new Map<string, HttpSession>();
  for (const session of options.personas) {
    personas[session.name] = createPersonaClient(
      supabaseUrl,
      options.anonKey,
      fetchImpl,
      { ...session, role: "authenticated" },
      options.uploadContentTypes,
    );
    if (session.accessToken !== undefined) {
      tokens.set(session.name, {
        token: session.accessToken,
        cookie: supabaseSessionCookie(supabaseUrl, session.accessToken, session.userId),
      });
    }
  }

  const anon = createPersonaClient(
    supabaseUrl,
    options.anonKey,
    fetchImpl,
    { name: "anon", userId: "", role: "anon" },
    options.uploadContentTypes,
  );

  return {
    personas,
    anon,
    http: createHttpClient(options.appUrl, fetchImpl, tokens, {}, options.appBlocked),
    ...(options.seeded === undefined ? {} : { seeded: options.seeded }),
    ...(options.repair === undefined ? {} : { repair: options.repair }),
    ...(options.tlsHosts === undefined || options.tlsHosts.length === 0
      ? {}
      : { tls: createTlsInspector(options.tlsHosts) }),
    ...(options.appDir === undefined ? {} : { files: { appDir: options.appDir } }),
  };
}
