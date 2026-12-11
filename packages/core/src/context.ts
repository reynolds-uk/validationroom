import { assertLoopbackUrl } from "./loopback.js";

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
  supabaseUrl: string;
  anonKey: string;
  appUrl: string;
  personas: PersonaSession[];
  seeded?: SeededRowRef[];
  fetchImpl?: typeof fetch;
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
        headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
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
      const url = new URL(`/rest/v1/${encodeURIComponent(table)}`, supabaseUrl);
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

    storage: createStorageClient(supabaseUrl, anonKey, session.accessToken, fetchImpl),
  };
}

interface HttpScope {
  authorization?: string;
}

function createHttpClient(
  baseUrl: string,
  fetchImpl: typeof fetch,
  tokens: ReadonlyMap<string, string>,
  scope: HttpScope = {},
): ScopedHttpClient {
  const base = new URL(baseUrl);
  const origin = base.origin;

  return {
    baseUrl: base.toString(),

    as(persona) {
      if (persona === "anon") {
        return createHttpClient(baseUrl, fetchImpl, tokens);
      }

      const token = tokens.get(persona);
      if (token === undefined) {
        throw new ScopeError(`No persona named "${persona}" can call the app.`);
      }

      return createHttpClient(baseUrl, fetchImpl, tokens, {
        authorization: `Bearer ${token}`,
      });
    },

    async request(input) {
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
export function createProbeContext(options: ProbeContextOptions): ProbeContext {
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");
  assertLoopbackUrl(options.appUrl, "app URL");

  const supabaseUrl = options.supabaseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  const personas: Record<string, PersonaClient> = {};
  const tokens = new Map<string, string>();
  for (const session of options.personas) {
    personas[session.name] = createPersonaClient(supabaseUrl, options.anonKey, fetchImpl, {
      ...session,
      role: "authenticated",
    });
    if (session.accessToken !== undefined) {
      tokens.set(session.name, session.accessToken);
    }
  }

  const anon = createPersonaClient(supabaseUrl, options.anonKey, fetchImpl, {
    name: "anon",
    userId: "",
    role: "anon",
  });

  return {
    personas,
    anon,
    http: createHttpClient(options.appUrl, fetchImpl, tokens),
    ...(options.seeded === undefined ? {} : { seeded: options.seeded }),
  };
}
