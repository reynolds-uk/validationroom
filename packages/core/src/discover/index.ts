import { assertLoopbackUrl } from "../loopback.js";
import type { AppModel } from "../types/app-model.js";
import { discoverAuth } from "./auth.js";
import { introspectDatabase } from "./postgres.js";
import { discoverApiRoutes } from "./routes.js";
import { discoverServerFunctions } from "./server-functions.js";

export { discoverNestedApps, type NestedApp } from "./routes.js";
export { discoverPages } from "./pages.js";
export { codeOnly } from "./express-routes.js";

export interface DiscoverOptions {
  /** Local Supabase API URL, e.g. http://127.0.0.1:54321. */
  supabaseUrl: string;
  /** Local anon key. Used only for settings checks; never written to output. */
  anonKey: string;
  /** Local Postgres connection string. */
  dbUrl: string;
  /** The Next `app/` directory, or the project folder that contains it. */
  appDir: string;
  fetchImpl?: typeof fetch;
}

/**
 * Builds the app model from the local database, storage and source. Refuses
 * non-loopback targets. Throws on an unreachable database or missing app
 * directory rather than returning a partial model.
 */
export async function discoverApp(options: DiscoverOptions): Promise<AppModel> {
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");
  assertLoopbackUrl(options.dbUrl, "database URL");

  const [database, auth, apiRoutes] = await Promise.all([
    introspectDatabase(options.dbUrl),
    discoverAuth({
      supabaseUrl: options.supabaseUrl,
      anonKey: options.anonKey,
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    }),
    Promise.resolve(discoverApiRoutes(options.appDir)),
  ]);

  const serverFunctions = discoverServerFunctions(options.appDir);

  return {
    tables: database.tables,
    // Left out when there are none, so apps without views keep the same model.
    ...(database.views.length === 0 ? {} : { views: database.views }),
    ...(database.functions.length === 0 ? {} : { functions: database.functions }),
    storage_buckets: database.storage_buckets,
    auth,
    api_routes: apiRoutes,
    ...(serverFunctions.length === 0 ? {} : { server_functions: serverFunctions }),
  };
}

/**
 * The app model for an app with no Supabase project: its routes and server
 * functions, read from the source. No tables, views or buckets, and nothing
 * is contacted.
 */
export function discoverAppFromSource(appDir: string): AppModel {
  const serverFunctions = discoverServerFunctions(appDir);
  return {
    tables: [],
    storage_buckets: [],
    auth: { anon_key_enabled: false },
    api_routes: discoverApiRoutes(appDir),
    ...(serverFunctions.length === 0 ? {} : { server_functions: serverFunctions }),
  };
}

export function serialiseAppModel(model: AppModel): string {
  return `${JSON.stringify(model, null, 2)}\n`;
}
