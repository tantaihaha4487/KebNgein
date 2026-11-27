import { authCurrentUserMessages as messages } from "@/i18n/messages/th/auth/auth";

import { cache } from "react";
import type { Session } from "next-auth";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { AuthorizationError } from "@/lib/auth/authorization-error";

// React cache deduplicates a render, never authority across separate requests.
export const getCurrentUser = cache(async (userId: string) => {
  if (!/^[a-f\d]{24}$/i.test(userId)) return null;
  await dbConnect();
  return UserModel.findById(userId, {
    isSuperAdmin: 1, superAdminSource: 1, isGroupAdmin: 1, groupId: 1,
    status: 1, studentRecordId: 1, name: 1, email: 1, image: 1,
  }).lean();
});

/** JWT identity selects the user; current database fields determine authority. */
export async function resolveCurrentSessionUser(user: Session["user"]): Promise<Session["user"]> {
  const fresh = await getCurrentUser(user.id);
  if (!fresh) throw new AuthorizationError(messages.requiredError, 401);
  return {
    ...user,
    name: fresh.name,
    email: fresh.email,
    image: fresh.image,
    isSuperAdmin: fresh.isSuperAdmin,
    isGroupAdmin: fresh.isGroupAdmin,
    groupId: fresh.groupId ? String(fresh.groupId) : null,
    role: fresh.isSuperAdmin || fresh.isGroupAdmin ? "admin" : "member",
    status: fresh.status,
    studentRecordId: fresh.studentRecordId ? String(fresh.studentRecordId) : null,
  };
}
