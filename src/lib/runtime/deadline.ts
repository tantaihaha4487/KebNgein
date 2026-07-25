/**
 * Vercel Hobby caps functions at 10s and maxDuration cannot raise it, so every cron-driven loop
 * has to stop itself before the platform stops it mid-write. The budget is deliberately below the
 * cap: the loop must have time to finish the iteration it is in and serialize a response.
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
