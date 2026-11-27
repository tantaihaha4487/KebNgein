import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { USER_ROLES, type UserRole } from "@/lib/constants";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}

/** Super-admin-only appointment/removal of a member as their cohort's Group admin. */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireSuperAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { userId } = await params;
  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const desiredRole = String(formData.get("role") ?? "");

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/admins", request);
    // Keep the destination in the admins area even when onboarding requests are waiting.
    url.searchParams.set("tab", "members");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!isUserRole(desiredRole)) return errorRedirect("invalid-role");

  await dbConnect();
  const targetUser = await UserModel.findById(userId);
  if (!targetUser || targetUser.status !== "active" || !targetUser.groupId) {
    return errorRedirect("not-active");
  }
  if (targetUser.isSuperAdmin) return errorRedirect("super-admin-target");
  const cohort = await CohortGroupModel.findById(targetUser.groupId, { cohortCode: 1 }).lean();
  const memberPage = cohort ? `/admin/${cohort.cohortCode}/members` : "/admin";
  const desiredGroupAdmin = desiredRole === "admin";
  if (targetUser.isGroupAdmin === desiredGroupAdmin) {
    return NextResponse.redirect(publicUrl(memberPage, request), 303);
  }
  const updated = await UserModel.findOneAndUpdate(
    { _id: targetUser._id, status: "active", groupId: targetUser.groupId, isGroupAdmin: targetUser.isGroupAdmin },
    { $set: { isGroupAdmin: desiredGroupAdmin } },
    { returnDocument: "after" }
  );
  if (!updated) return errorRedirect("not-active");

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: targetUser.groupId,
    category: "admin",
    action: desiredGroupAdmin ? "group_admin_granted" : "group_admin_revoked",
    entityType: "User",
    entityId: targetUser._id,
    metadata: { targetEmail: targetUser.email, groupAdmin: desiredGroupAdmin },
  });

  if (updated.id === admin.id) {
    await unstable_update({});
  }

  return NextResponse.redirect(publicUrl(memberPage, request), 303);
}
