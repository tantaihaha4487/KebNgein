import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { USER_ROLES, type UserRole } from "@/lib/constants";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}

/** Requirement §8.1: grant/revoke admin role for active users, never removing the last admin. */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireAdmin();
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
    const url = new URL("/admin/members", request.url);
    // Named explicitly: with a non-empty approval queue the page defaults to the pending
    // tab, which is not where a role change happened.
    url.searchParams.set("tab", "members");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!isUserRole(desiredRole)) return errorRedirect("invalid-role");

  await dbConnect();
  const targetUser = await UserModel.findById(userId);
  if (!targetUser || targetUser.status !== "active") {
    return errorRedirect("not-active");
  }

  if (targetUser.role === desiredRole) {
    return NextResponse.redirect(new URL("/admin/members?tab=members", request.url), 303);
  }

  const isRevokingAdmin = targetUser.role === "admin" && desiredRole === "member";
  if (isRevokingAdmin) {
    // Fast-path only — this count-then-write is NOT the actual guard, since two
    // concurrent revokes of two different admins could both read count > 1
    // before either writes. The real guard is the post-write check below.
    const adminCount = await UserModel.countDocuments({ role: "admin", status: "active" });
    if (adminCount <= 1) return errorRedirect("last-admin");
  }

  targetUser.role = desiredRole;
  await targetUser.save();

  if (isRevokingAdmin) {
    const remainingAdmins = await UserModel.countDocuments({ role: "admin", status: "active" });
    if (remainingAdmins === 0) {
      // Lost a race with another concurrent revoke — self-heal immediately
      // rather than leave the app with zero admins (requirement §8.1).
      targetUser.role = "admin";
      await targetUser.save();
      return errorRedirect("last-admin");
    }
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "admin",
    action: desiredRole === "admin" ? "role_granted" : "role_revoked",
    entityType: "User",
    entityId: targetUser._id,
    metadata: { targetEmail: targetUser.email },
  });

  if (targetUser.id === admin.id) {
    await unstable_update({});
  }

  return NextResponse.redirect(new URL("/admin/members?tab=members", request.url), 303);
}
