export interface RateLimitResult {
  allowed: boolean;
  /** Requests left in the current window. */
  remaining: number;
  /** How long until the window resets, in milliseconds. */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

export interface RateLimiterOptions {
  /** Requests allowed per key in one window. */
  limit: number;
  windowMs: number;
  /** For tests. Defaults to Date.now. */
  now?: () => number;
  /** Above this many keys, expired ones are swept. Defaults to 1000. */
  maxKeys?: number;
}

interface Window {
  count: number;
  resetAt: number;
}

/**
 * A fixed-window limiter kept in memory. It limits one process only, which is
 * enough for a local deployment; several server instances would each keep
 * their own counts.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 1000;
  const windows = new Map<string, Window>();

  function sweep(at: number): void {
    for (const [key, window] of windows) {
      if (window.resetAt <= at) {
        windows.delete(key);
      }
    }
  }

  return {
    check(key: string): RateLimitResult {
      const at = now();
      let window = windows.get(key);
      if (window === undefined || window.resetAt <= at) {
        if (windows.size >= maxKeys) {
          sweep(at);
        }
        window = { count: 0, resetAt: at + options.windowMs };
        windows.set(key, window);
      }
      const retryAfterMs = Math.max(0, window.resetAt - at);
      if (window.count >= options.limit) {
        return { allowed: false, remaining: 0, retryAfterMs };
      }
      window.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, options.limit - window.count),
        retryAfterMs,
      };
    },
  };
}
