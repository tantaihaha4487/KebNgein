export type SignInFailureCode = "AccountEmailConflict" | "ServerError";

/**
 * Classifies a throw from the sign-in DB step (dbConnect + user upsert in
 * src/auth.ts) into a user-facing error code.
 *
 * Why this exists: Auth.js wraps *any* throw from the signIn callback in
 * `AccessDenied` (@auth/core/lib/actions/callback/index.js), which our error page
 * used to render as "wrong domain" — so a MongoDB outage told a legitimate
 * @ubu.ac.th user their email was wrong. The callback catches instead and returns
 * a redirect string built from this code.
 */
export function classifySignInFailure(err: unknown): SignInFailureCode {
  if (isDuplicateEmailError(err)) return "AccountEmailConflict";
  return "ServerError";
}

/**
 * The user upsert matches on `googleId`, but `email` carries its own unique index
 * (user.model.ts). A pre-existing row with the same email under a different
 * googleId — e.g. a leftover mock user, whose googleId is `mock-<email>` — makes
 * real Google sign-in fail on every attempt until that row is dealt with.
 */
function isDuplicateEmailError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;

  const candidate = err as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
    message?: unknown;
  };

  const isDuplicateKey =
    candidate.code === 11000 ||
    (typeof candidate.message === "string" && candidate.message.includes("E11000"));
  if (!isDuplicateKey) return false;

  if (candidate.keyPattern && "email" in candidate.keyPattern) return true;
  if (candidate.keyValue && "email" in candidate.keyValue) return true;

  // Fall back to the driver's message text when the structured key info is absent.
  return typeof candidate.message === "string" && /index:\s*email/.test(candidate.message);
}
