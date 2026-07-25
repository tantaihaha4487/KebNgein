import { timingSafeEqual } from "node:crypto";

/**
 * Minimum length for CRON_SECRET. Short enough not to reject a reasonable existing secret,
 * long enough that the fail-closed check below can't be satisfied by a guessable value.
 */
const MIN_CRON_SECRET_LENGTH = 16;

/**
 * Requirement §6.2: the only thing standing between the public internet and the billing/email
 * cron routes. `middleware.ts` deliberately treats `/api/cron/*` as public
 * (`lib/auth/auth.config.ts`) so Vercel's unauthenticated cron request isn't redirected, which
 * makes this the entire authorization boundary for those routes.
 *
 * Fails closed on a missing secret. The naive form —
 * `authHeader !== \`Bearer ${process.env.CRON_SECRET}\`` — builds the comparison target by
 * interpolation, so an unset variable makes the expected value the literal string
 * "Bearer undefined" and anyone sending that header can trigger a billing run. An empty value
 * (the shape `.env.example` ships) is just as bad: "Bearer ". Neither is hypothetical — a
 * missed environment variable on a new Vercel project produces exactly the first case.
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
