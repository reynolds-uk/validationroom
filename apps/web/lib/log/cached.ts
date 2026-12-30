import { revalidateTag, unstable_cache } from "next/cache";

import { registry } from "../registry";
import { createLogReader, RECEIPT_LOG_TAG, type LogReader } from "./reader";
import { computeLogStats, type LogStats } from "./stats";
import { getReadStore } from "./supabase";

/**
 * The log as the site's pages read it, through Next's cache. Throws
 * LogNotConfiguredError when the deployment has no log.
 */
export function getLogReader(): LogReader {
  return createLogReader(getReadStore(), (read, key, options) => unstable_cache(read, key, options));
}

/** Counted at most once an hour, because it needs every row's results. */
export function getLogStats(): Promise<LogStats & { counted_at: string }> {
  const reader = getLogReader();
  return unstable_cache(
    async () => ({
      ...computeLogStats(await reader.ruleHistory(), registry),
      counted_at: new Date().toISOString(),
    }),
    ["log-stats-v1"],
    { revalidate: 60 * 60 },
  )();
}

/** Called after a receipt is published, so pages show it at once. */
export function refreshLog(): void {
  revalidateTag(RECEIPT_LOG_TAG);
}
