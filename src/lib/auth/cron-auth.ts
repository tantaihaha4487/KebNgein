import { timingSafeEqual } from "node:crypto";

/**
 * Minimum length for CRON_SECRET. Short enough not to reject a reasonable existing secret,
 * long enough that the fail-closed check below can't be satisfied by a guessable value.
 */
const MIN_CRON_SECRET_LENGTH = 16;

/**
 * Requirement §6.2: the billing and email cron routes use the scheduler's bearer token
 * for authorization. Middleware lets `/api/cron/*` through without a user session.
 * Validate the configured secret before comparing tokens so missing or empty config
 * fails closed.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (typeof secret !== "string" || secret.length < MIN_CRON_SECRET_LENGTH) return false;

  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return false;

  const provided = Buffer.from(header.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  // timingSafeEqual throws on length mismatch, so the length check has to come first — which
  // leaks the secret's length and nothing else.
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}
