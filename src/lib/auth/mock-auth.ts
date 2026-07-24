/**
 * Test-only mock login is gated by THREE independent conditions, all required:
 *  1. NODE_ENV is never "production"
 *  2. ALLOW_MOCK_AUTH === "true" — this must only ever be set in .env.test / the
 *     Playwright-spawned server env, NEVER in the real .env used for dev/prod.
 *  3. The resolved MONGODB_URI "looks like" a test database, so this stays inert
 *     even if 1+2 pass but someone points a preview deploy at a dev/prod DB.
 */
export function isMockAuthAllowed(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.ALLOW_MOCK_AUTH !== "true") return false;

  const uri = process.env.MONGODB_URI ?? "";
  if (!looksLikeTestDatabase(uri)) return false;

  return true;
}

export function looksLikeTestDatabase(uri: string): boolean {
  try {
    const withoutQuery = uri.split("?")[0];
    const dbName = withoutQuery.split("/").pop() ?? "";
    return /test/i.test(dbName);
  } catch {
    return false;
  }
}
