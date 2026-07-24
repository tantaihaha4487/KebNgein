import { auth } from "@/auth";
import type { Session } from "next-auth";

export class AuthorizationError extends Error {
  constructor(
    message: string,
    public status: 401 | 403 = 401
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** Any signed-in user, regardless of onboarding/role status. */
export async function requireUser(): Promise<Session["user"]> {
  const session = await auth();
  if (!session?.user) throw new AuthorizationError("ต้องเข้าสู่ระบบก่อน", 401);
  return session.user;
}

/** Signed-in, active, linked member (or admin). Onboarding/pending/rejected/disabled are rejected. */
export async function requireActiveMember(): Promise<Session["user"]> {
  const user = await requireUser();
  if (user.status !== "active") {
    throw new AuthorizationError("บัญชีของคุณกำลังรอแอดมินตรวจสอบ", 403);
  }
  return user;
}

/** Signed-in, active, admin-role user. This — not middleware — is the real authorization boundary. */
export async function requireAdmin(): Promise<Session["user"]> {
  const user = await requireActiveMember();
  if (user.role !== "admin") {
    throw new AuthorizationError("ต้องเป็นแอดมินเท่านั้น", 403);
  }
  return user;
}
