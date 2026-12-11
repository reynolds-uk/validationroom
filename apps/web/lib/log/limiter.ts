import { createRateLimiter, type RateLimiter } from "./rate-limit";

/** One hour window, shared by the per-repo and per-IP keys. */
export const LOG_RATE_LIMIT = { limit: 30, windowMs: 60 * 60 * 1000 };

let limiter: RateLimiter | undefined;

/** The process-wide limiter, so counts carry across requests. */
export function getLimiter(): RateLimiter {
  limiter ??= createRateLimiter(LOG_RATE_LIMIT);
  return limiter;
}
