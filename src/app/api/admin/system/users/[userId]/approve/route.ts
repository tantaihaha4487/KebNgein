import { Types } from "mongoose";
import { enqueueStudentReview } from "@/lib/notifications/enqueue";
import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { deriveCohortCode } from "@/lib/cohorts";
import { validateStudentId } from "@/lib/validation/student-id";
import { writeAuditLog } from "@/lib/audit/log";
import {
  buildPendingRetroactiveBillingIntent,
  isRetroactiveBillingEnabled,
  runPreparedRetroactiveBilling,
} from "@/lib/billing/retroactive-member-billing";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === 11000;
}

/** Requirement §10.7: admin approve — may create/link a Student Record, then activate the user. */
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
  const studentIdValidation = validateStudentId(String(formData.get("studentId") ?? ""));
  const fullName = String(formData.get("fullName") ?? "").trim();

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/pending", request);
    // The tab is named explicitly because the page's default tab depends on whether the
    // queue is empty — approving the last request would otherwise bounce the admin to the
    // member list mid-review.
    url.searchParams.set("tab", "pending");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!studentIdValidation.valid) return errorRedirect("invalid-student-id");

  await dbConnect();
  const targetUser = await UserModel.findById(userId);
  if (!targetUser || targetUser.status !== "pending") {
    return errorRedirect("not-pending");
  }

  let record = await StudentRecordModel.findOne({ studentId: studentIdValidation.value });
  if (!record) {
    const cohortCode = deriveCohortCode(studentIdValidation.value);
    const cohort = await CohortGroupModel.findOne({ cohortCode, status: "active" }).lean();
    if (!cohort) return errorRedirect("unknown-cohort");
    try {
      record = await StudentRecordModel.create({
        studentId: studentIdValidation.value,
        groupId: cohort._id,
        fullName: fullName || targetUser.name,
        status: "available",
      });
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      record = await StudentRecordModel.findOne({ studentId: studentIdValidation.value });
    }
  }
  if (!record) return errorRedirect("record-lookup-failed");
  const recordCohort = await CohortGroupModel.findById(record.groupId, { status: 1 }).lean();
  if (!recordCohort || recordCohort.status !== "active") return errorRedirect("cohort-closed");

  const retroactiveEnabled = await isRetroactiveBillingEnabled();

  /*
    Atomic conditional claim (not check-then-write): guards against a concurrent
    approval/self-onboarding race for the same Student Record.

    Only a genuinely free record can be *claimed*. The filter used to also accept a record already
    linked to this same user, which made the claim non-exclusive — two concurrent approvals of one
    pending user both "succeeded", and the one that then lost the user transition below released
    the record the winner had just linked, leaving an active user pointing at an `available` record
    that anyone else could take. Tracking who actually claimed it is what makes the release safe.
  */
  const claimed = await StudentRecordModel.findOneAndUpdate(
    { _id: record._id, linkedUserId: null },
    { $set: { status: "linked", linkedUserId: targetUser._id } },
    { returnDocument: "after" }
  );
  const claimedByThisRequest = claimed !== null;

  // A record already linked to this same user is legitimate — self-onboarding may have linked it
  // before an admin approved. It is ours to use, but not ours to release.
  const owned =
    claimed ?? (String(record.linkedUserId ?? "") === String(targetUser._id) ? record : null);
  if (!owned) return errorRedirect("already-linked");

  if (!claimedByThisRequest && owned.status !== "linked") {
    // Idempotent repair: linked to us, but left in some other status by an earlier partial write.
    await StudentRecordModel.updateOne(
      { _id: owned._id, linkedUserId: targetUser._id },
      { $set: { status: "linked" } }
    );
  }

  const pendingRetroactiveBilling = retroactiveEnabled
    ? buildPendingRetroactiveBillingIntent({
        groupId: owned.groupId,
        source: "admin_approve",
        actor: { userId: admin.id, email: admin.email ?? "" },
      })
    : null;

  // Atomic conditional transition, not check-then-write: guards against a
  // concurrent reject (or a second approve) racing on the same pending user.
  const activatedUser = await UserModel.findOneAndUpdate(
    { _id: targetUser._id, status: "pending" },
    {
      $set: {
        status: "active",
        studentReviewId: new Types.ObjectId(),
        studentRecordId: owned._id,
        groupId: owned.groupId,
        submittedStudentId: studentIdValidation.value,
        rejectionReason: null,
        ...(pendingRetroactiveBilling ? { pendingRetroactiveBilling } : {}),
      },
    },
    { returnDocument: "after" }
  );

  if (!activatedUser) {
    // Lost the race — release the claim, but only if this request is the one that took it.
    // Releasing a record we merely found already linked would undo the winner's work.
    if (claimedByThisRequest) {
      await StudentRecordModel.findOneAndUpdate(
        { _id: owned._id, linkedUserId: targetUser._id },
        { $set: { status: "available", linkedUserId: null } }
      );
    }
    return errorRedirect("not-pending");
  }

  await enqueueStudentReview(activatedUser);

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: owned.groupId,
    category: "onboarding",
    action: "user_approved",
    entityType: "User",
    entityId: targetUser._id,
    metadata: { studentId: studentIdValidation.value, studentRecordId: String(owned._id) },
  });
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: owned.groupId,
    category: "student_record",
    action: "linked",
    entityType: "StudentRecord",
    entityId: owned._id,
    metadata: { userId: String(targetUser._id), viaApproval: true },
  });

  await runPreparedRetroactiveBilling({
    userId: targetUser._id,
    pending: pendingRetroactiveBilling,
  });

  return NextResponse.redirect(publicUrl("/admin/system/pending", request), 303);
}
