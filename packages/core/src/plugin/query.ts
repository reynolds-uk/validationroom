import { Client, type QueryResult } from "pg";
import { assertLoopbackUrl } from "../loopback.js";
import type { AdvisoryContext } from "./advisory.js";

/**
 * Builds the advisory context from a local Postgres URL. Every call opens a
 * short connection, starts a read-only transaction with a timeout, runs the
 * plugin's SQL and rolls back. A plugin cannot write through it, and a long
 * query cannot hang the run.
 */
export function createReadOnlyQuery(
  dbUrl: string,
  options: { statementTimeoutMs?: number } = {},
): AdvisoryContext["query"] {
  assertLoopbackUrl(dbUrl, "database URL");
  const timeout = Math.max(1, Math.round(options.statementTimeoutMs ?? 60_000));

  return async (sql: string): Promise<Record<string, unknown>[]> => {
    if (typeof sql !== "string" || sql.trim().length === 0) {
      throw new Error("The advisory query is empty.");
    }

    const client = new Client({
      connectionString: dbUrl,
      application_name: "validationroom-advisory",
    });
    await client.connect();

    try {
      // Set the session default as well as the transaction, so a plugin that
      // commits inside its SQL still cannot write afterwards.
      await client.query("set default_transaction_read_only = on");
      await client.query(`set statement_timeout = ${timeout}`);
      await client.query("begin");
      await client.query("set transaction read only");
      await client.query(`set local statement_timeout = ${timeout}`);

      const result = await client.query(sql);
      await client.query("commit");

      const last = Array.isArray(result)
        ? (result[result.length - 1] as QueryResult | undefined)
        : (result as QueryResult);
      return (last?.rows ?? []) as Record<string, unknown>[];
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        // The connection may already be broken; the original error is the useful one.
      }
      throw error;
    } finally {
      await client.end();
    }
  };
}
