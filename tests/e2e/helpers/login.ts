import type { BrowserContext } from "@playwright/test";
import type { UserRole, UserStatus } from "@/lib/constants";

/**
 * Mints a real Auth.js session by POSTing to the test-only mock-login route
 * (gated by src/lib/auth/mock-auth.ts — 404s outside test env) and lets it
 * set the session cookie. `context.request` shares its cookie jar with the
 * browser context it belongs to, so no manual cookie parsing/injection is
 * needed — subsequent page.goto() calls in this context are authenticated.
 *
 * Returns the upserted user's id, for tests that need to hit a
 * `/api/admin/.../[userId]/...` route against the account they just signed in as.
 */
export async function loginAs(
  context: BrowserContext,
  options: {
    email: string;
    name?: string;
    role?: UserRole;
    status?: UserStatus;
    studentRecordId?: string | null;
  }
): Promise<string> {
  const response = await context.request.post("/api/auth/mock-login", {
    data: {
      email: options.email,
      name: options.name ?? "Mock User",
      role: options.role ?? "member",
      status: options.status ?? "active",
      studentRecordId: options.studentRecordId ?? null,
    },
  });
  if (!response.ok()) {
    throw new Error(`mock-login failed: ${response.status()} ${await response.text()}`);
  }
  const body = (await response.json()) as { userId: string };
  return body.userId;
}
