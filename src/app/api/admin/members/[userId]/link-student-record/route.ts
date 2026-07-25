import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";

/**
 * Requirement §8.1: an active user with no linked Student Record — most often a
 * bootstrap admin auto-activated from `ADMIN_EMAILS` before any roster existed — can
 * manage the app but is never billable, because `getEligibleMembers()` requires a
 * Student Record to bill against. Turning on "รวมแอดมินในรายการเก็บเงิน" alone does
 * nothing for them; this is the action that actually makes them payable.
 */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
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
  const formData = await request.formData();
  const studentRecordId = String(formData.get("studentRecordId") ?? "");

  const errorRedirect = (error: string) => {
    const url = new URL("/admin/members", request.url);
    // Named explicitly: with a non-empty approval queue the page defaults to the pending
    // tab, which is not where this action was taken.
    url.searchParams.set("tab", "members");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(studentRecordId)) {
    return errorRedirect("invalid-student-record");
  }

  await dbConnect();
  const targetUser = await UserModel.findById(userId);
  if (!targetUser || targetUser.status !== "active") return errorRedirect("not-active");
  if (targetUser.studentRecordId) return errorRedirect("already-has-student-record");

  // Atomic conditional claim (not check-then-write), same shape as the approve flow:
  // a disabled record, or one another user already holds, matches nothing.
  const claimed = await StudentRecordModel.findOneAndUpdate(
    {
      _id: studentRecordId,
      status: { $ne: "disabled" },
      $or: [{ linkedUserId: null }, { linkedUserId: targetUser._id }],
    },
    { $set: { status: "linked", linkedUserId: targetUser._id } },
    { returnDocument: "after" }
  );
  if (!claimed) return errorRedirect("student-record-unavailable");

  const linkedUser = await UserModel.findOneAndUpdate(
    { _id: targetUser._id, status: "active", studentRecordId: null },
    { $set: { studentRecordId: claimed._id, submittedStudentId: claimed.studentId } },
    { returnDocument: "after" }
  );

  if (!linkedUser) {
    // Lost a race with another link/approval — release the claim rather than leave the
    // record linked to a user that never got the pointer back.
    await StudentRecordModel.findOneAndUpdate(
      { _id: claimed._id, linkedUserId: targetUser._id },
      { $set: { status: "available", linkedUserId: null } }
    );
    return errorRedirect("already-has-student-record");
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "student_record",
    action: "linked",
    entityType: "StudentRecord",
    entityId: claimed._id,
    metadata: { userId: String(targetUser._id), studentId: claimed.studentId, viaAdminLink: true },
  });

  // The session carries no studentRecordId today, but an admin linking their own record
  // changes their billable state — refresh so nothing downstream reads stale claims.
  if (String(targetUser._id) === admin.id) {
    await unstable_update({});
  }

  return NextResponse.redirect(new URL("/admin/members?tab=members", request.url), 303);
}
