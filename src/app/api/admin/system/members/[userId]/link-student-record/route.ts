import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { linkStudentRecord } from "@/lib/onboarding/link-student-record";
import { CohortGroupModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { backfillMemberRetroactiveCollections } from "@/lib/billing/retroactive-member-billing";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/**
 * Requirement §8.1: an active user with no linked Student Record — most often a
 * bootstrap admin auto-activated from `ADMIN_EMAILS` before any roster existed — can
 * manage the app but is never billable, because `getEligibleMembers()` requires a
 * Student Record to bill against. Turning on "รวมแอดมินในรายการเก็บเงิน" alone does
 * nothing for them; this is the action that actually makes them payable.
 */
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
  const studentRecordId = String(formData.get("studentRecordId") ?? "");

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/students", request);
    // Named explicitly: with a non-empty approval queue the page defaults to the pending
    // tab, which is not where this action was taken.
    url.searchParams.set("tab", "members");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(studentRecordId)) {
    return errorRedirect("invalid-student-record");
  }

  const result = await linkStudentRecord(userId, studentRecordId);
  if (!result.ok) return errorRedirect(result.error);
  const claimed = result.record;
  const cohort = await CohortGroupModel.findById(claimed.groupId, { cohortCode: 1 }).lean();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: claimed.groupId,
    category: "student_record",
    action: "linked",
    entityType: "StudentRecord",
    entityId: claimed._id,
    metadata: { userId: userId, studentId: claimed.studentId, viaAdminLink: true },
  });

  await backfillMemberRetroactiveCollections({
    userId,
    groupId: claimed.groupId,
    source: "admin_link",
    actor: { userId: admin.id, email: admin.email ?? "" },
  }).catch((err) => {
    console.error("Retroactive billing backfill failed on admin link", err);
  });

  // The session carries no studentRecordId today, but an admin linking their own record
  // changes their billable state — refresh so nothing downstream reads stale claims.
  if (userId === admin.id) {
    await unstable_update({});
  }

  return NextResponse.redirect(publicUrl(cohort ? `/admin/${cohort.cohortCode}/members` : "/admin", request), 303);
}
