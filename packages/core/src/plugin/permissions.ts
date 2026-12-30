import {
  ScopeError,
  type PersonaClient,
  type ProbeContext,
  type ScopedHttpClient,
  type StorageClient,
} from "../context.js";
import type { ProbePermissions, TargetKind } from "./types.js";

/** Raised when a plugin calls a target its manifest did not declare. */
export class TargetRefusedError extends ScopeError {
  constructor(message: string) {
    super(message);
    this.name = "TargetRefusedError";
  }
}

function refusal(plugin: string, target: TargetKind): TargetRefusedError {
  return new TargetRefusedError(`Plugin "${plugin}" did not declare the "${target}" permission.`);
}

function guardStorage(storage: StorageClient, plugin: string, allowed: boolean): StorageClient {
  const check = (): void => {
    if (!allowed) {
      throw refusal(plugin, "supabase-storage");
    }
  };

  return {
    download(bucket, path) {
      check();
      return storage.download(bucket, path);
    },
    downloadPublic(bucket, path) {
      check();
      return storage.downloadPublic(bucket, path);
    },
    list(bucket, prefix) {
      check();
      return storage.list(bucket, prefix);
    },
    upload(bucket, path, body) {
      check();
      return storage.upload(bucket, path, body);
    },
    remove(bucket, path) {
      check();
      return storage.remove(bucket, path);
    },
  };
}

function guardPersona(
  persona: PersonaClient,
  plugin: string,
  restAllowed: boolean,
  storageAllowed: boolean,
): PersonaClient {
  return {
    name: persona.name,
    userId: persona.userId,
    role: persona.role,
    rest(table, options) {
      if (!restAllowed) {
        throw refusal(plugin, "supabase-rest");
      }
      return persona.rest(table, options);
    },
    storage: guardStorage(persona.storage, plugin, storageAllowed),
  };
}

function guardHttp(client: ScopedHttpClient, plugin: string, allowed: boolean): ScopedHttpClient {
  const check = (): void => {
    if (!allowed) {
      throw refusal(plugin, "app-http");
    }
  };

  return {
    baseUrl: client.baseUrl,
    as(persona) {
      check();
      return guardHttp(client.as(persona), plugin, allowed);
    },
    request(input) {
      check();
      return client.request(input);
    },
  };
}

/**
 * Gives a plugin only the clients its manifest declares. Calls outside the
 * declaration throw a ScopeError, which the runner reports as not_tested.
 */
export function restrictContext(
  context: ProbeContext,
  permissions: ProbePermissions,
  plugin: string,
): ProbeContext {
  const restAllowed = permissions.targets.includes("supabase-rest");
  const storageAllowed = permissions.targets.includes("supabase-storage");
  const httpAllowed = permissions.targets.includes("app-http");

  const personas: Record<string, PersonaClient> = {};
  for (const [name, persona] of Object.entries(context.personas)) {
    personas[name] = guardPersona(persona, plugin, restAllowed, storageAllowed);
  }

  return {
    personas,
    anon: guardPersona(context.anon, plugin, restAllowed, storageAllowed),
    http: guardHttp(context.http, plugin, httpAllowed),
    ...(context.seeded === undefined ? {} : { seeded: context.seeded }),
    ...(context.repair === undefined || !restAllowed ? {} : { repair: context.repair }),
    ...(context.tls === undefined || !permissions.targets.includes("public-tls")
      ? {}
      : { tls: context.tls }),
    ...(context.files === undefined || !permissions.targets.includes("app-files")
      ? {}
      : { files: context.files }),
  };
}
