import type { Receipt } from "@validationroom/core/types";
import type { SigstoreBundle } from "@validationroom/sign";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { GENESIS_HASH, type LogEntry } from "./chain";
import { ChainConflictError, DuplicateIdError, type EntryStore, type LogEntryDraft } from "./store";

export interface LogEnv {
  url: string;
  anonKey: string;
  /** Only the API routes that append need it. */
  serviceRoleKey?: string;
}

export class LogNotConfiguredError extends Error {
  constructor(detail: string) {
    super(`The receipt log is not configured: ${detail}`);
    this.name = "LogNotConfiguredError";
  }
}

/** Reads the log settings from the environment, or undefined when unset. */
export function readLogEnv(
  env: Record<string, string | undefined> = process.env,
): LogEnv | undefined {
  const url = env["NEXT_PUBLIC_SUPABASE_URL"] ?? env["SUPABASE_URL"];
  // The Vercel Supabase integration may set the newer publishable and secret
  // key names instead of (or as well as) the classic anon and service-role ones.
  const anonKey =
    env["NEXT_PUBLIC_SUPABASE_ANON_KEY"] ??
    env["SUPABASE_ANON_KEY"] ??
    env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] ??
    env["SUPABASE_PUBLISHABLE_KEY"];
  // An exported but empty variable is as good as unset.
  if (url === undefined || url === "" || anonKey === undefined || anonKey === "") {
    return undefined;
  }
  const serviceRoleKey = env["SUPABASE_SERVICE_ROLE_KEY"] ?? env["SUPABASE_SECRET_KEY"];
  return {
    url,
    anonKey,
    ...(serviceRoleKey === undefined || serviceRoleKey === "" ? {} : { serviceRoleKey }),
  };
}

interface ReceiptRow {
  seq: number;
  id: string;
  repo: string;
  commit: string;
  receipt: Receipt;
  bundle: SigstoreBundle;
  identity: string;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

function toEntry(row: ReceiptRow): LogEntry {
  return {
    seq: row.seq,
    id: row.id,
    repo: row.repo,
    commit: row.commit,
    receipt: row.receipt,
    bundle: row.bundle,
    identity: row.identity,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
    createdAt: row.created_at,
  };
}

export interface LogHead {
  headHash: string;
  entryCount: number;
  createdAt: string;
}

interface HeadRow {
  head_hash: string;
  entry_count: number;
  created_at: string;
}

function toHead(row: HeadRow): LogHead {
  return { headHash: row.head_hash, entryCount: row.entry_count, createdAt: row.created_at };
}

/**
 * The log in Supabase. Appends rely on `prev_hash` being unique, so two
 * concurrent inserts cannot both extend the same head.
 */
export class SupabaseEntryStore implements EntryStore {
  constructor(private readonly client: SupabaseClient) {}

  async get(id: string): Promise<LogEntry | undefined> {
    const { data, error } = await this.client
      .from("receipts")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error !== null) {
      throw new Error(`Could not read the receipt log: ${error.message}`);
    }
    return data === null ? undefined : toEntry(data as ReceiptRow);
  }

  async head(): Promise<{ prevHash: string; seq: number }> {
    const { data, error } = await this.client
      .from("receipts")
      .select("entry_hash, seq")
      .order("seq", { ascending: false })
      .limit(1);
    if (error !== null) {
      throw new Error(`Could not read the receipt log: ${error.message}`);
    }
    const row = ((data ?? []) as { entry_hash: string; seq: number }[])[0];
    return row === undefined
      ? { prevHash: GENESIS_HASH, seq: 0 }
      : { prevHash: row.entry_hash, seq: row.seq };
  }

  async insert(draft: LogEntryDraft): Promise<LogEntry> {
    const { data, error } = await this.client
      .from("receipts")
      .insert({
        id: draft.id,
        repo: draft.repo,
        commit: draft.commit,
        receipt: draft.receipt,
        bundle: draft.bundle,
        identity: draft.identity,
        prev_hash: draft.prevHash,
        entry_hash: draft.entryHash,
        created_at: draft.createdAt,
      })
      .select("*")
      .single();
    if (error !== null) {
      if (error.code === "23505") {
        const where = `${error.details ?? ""} ${error.message}`;
        if (where.includes("prev_hash")) {
          throw new ChainConflictError();
        }
        if (where.includes("id") || where.includes("pkey")) {
          throw new DuplicateIdError(draft.id);
        }
      }
      throw new Error(`Could not append to the receipt log: ${error.message}`);
    }
    return toEntry(data as ReceiptRow);
  }

  async list(): Promise<LogEntry[]> {
    const { data, error } = await this.client
      .from("receipts")
      .select("*")
      .order("seq", { ascending: true });
    if (error !== null) {
      throw new Error(`Could not read the receipt log: ${error.message}`);
    }
    return ((data ?? []) as ReceiptRow[]).map(toEntry);
  }

  /** Records a published head. A repeated head returns the row already stored. */
  async appendHead(headHash: string, entryCount: number): Promise<LogHead> {
    const { data, error } = await this.client
      .from("log_heads")
      .insert({ head_hash: headHash, entry_count: entryCount })
      .select("*")
      .single();
    if (error !== null) {
      if (error.code === "23505") {
        const existing = await this.client
          .from("log_heads")
          .select("*")
          .eq("head_hash", headHash)
          .single();
        if (existing.error === null) {
          return toHead(existing.data as HeadRow);
        }
      }
      throw new Error(`Could not publish the log head: ${error.message}`);
    }
    return toHead(data as HeadRow);
  }

  async listHeads(limit = 10): Promise<LogHead[]> {
    const { data, error } = await this.client
      .from("log_heads")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error !== null) {
      throw new Error(`Could not read the published log heads: ${error.message}`);
    }
    return ((data ?? []) as HeadRow[]).map(toHead);
  }
}

export function createReadStore(env: LogEnv): SupabaseEntryStore {
  return new SupabaseEntryStore(
    createClient(env.url, env.anonKey, { auth: { persistSession: false } }),
  );
}

export function createWriteStore(env: LogEnv): SupabaseEntryStore {
  if (env.serviceRoleKey === undefined) {
    throw new LogNotConfiguredError("SUPABASE_SERVICE_ROLE_KEY is needed to append to the log.");
  }
  return new SupabaseEntryStore(
    createClient(env.url, env.serviceRoleKey, { auth: { persistSession: false } }),
  );
}

const NOT_CONFIGURED =
  "set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY to publish.";

export function getReadStore(): SupabaseEntryStore {
  const env = readLogEnv();
  if (env === undefined) {
    throw new LogNotConfiguredError(NOT_CONFIGURED);
  }
  return createReadStore(env);
}

export function getWriteStore(): SupabaseEntryStore {
  const env = readLogEnv();
  if (env === undefined) {
    throw new LogNotConfiguredError(NOT_CONFIGURED);
  }
  return createWriteStore(env);
}
