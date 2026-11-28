/**
 * Scheduled work uses a shared time budget to bound each invocation. Loops stop
 * between items so they can finish the current write and leave remaining work for
 * a later invocation.
 */
export const CRON_BUDGET_MS = 8_000;

export type Deadline = {
  expired: () => boolean;
  remainingMs: () => number;
};

export function createDeadline(budgetMs = CRON_BUDGET_MS): Deadline {
  const endsAt = Date.now() + budgetMs;
  return {
    expired: () => Date.now() >= endsAt,
    remainingMs: () => endsAt - Date.now(),
  };
}
