import { apiOnboardingStudentIdRouteMessages as messages } from "@/i18n/messages/th/auth/api-onboarding";

import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { validateStudentId } from "@/lib/validation/student-id";
import { canOnboardIntoCohort, determineStudentIdOutcome } from "@/lib/onboarding/match-student-id";
import { deriveCohortCode } from "@/lib/cohorts";
import {
  buildPendingRetroactiveBillingIntent,
  isRetroactiveBillingEnabled,
  runPreparedRetroactiveBilling,
} from "@/lib/billing/retroactive-member-billing";
import { claimOnboardingStudentRecord } from "@/lib/onboarding/claim-student-record";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

function getAdminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

/** Requirement §10.3-§10.6 + §8.1 bootstrap-admin carve-out. */
export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let sessionUser;
  try {
    sessionUser = await requireUser();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const validation = validateStudentId(String(formData.get("studentId") ?? ""));
  if (!validation.valid) {
    const destination = sessionUser.status === "rejected" ? "/onboarding/rejected" : "/onboarding/student-id";
    const url = publicUrl(destination, request);
    url.searchParams.set("error", "invalid");
    return NextResponse.redirect(url, 303);
  }

  await dbConnect();
  const dbUser = await UserModel.findById(sessionUser.id);
  if (!dbUser) {
    return NextResponse.json({ error: messages.error }, { status: 404 });
  }

  // Only onboarding/rejected users may (re)submit — active/pending users
  // re-hitting this endpoint (stale tab, replayed form) are just bounced home.
  if (dbUser.status !== "onboarding" && dbUser.status !== "rejected") {
    return NextResponse.redirect(publicUrl("/", request), 303);
  }
  if (!dbUser.pdpaConsentAt) {
    return NextResponse.redirect(publicUrl("/onboarding", request), 303);
  }

  const record = await StudentRecordModel.findOne({ studentId: validation.value });
  const cohortCode = deriveCohortCode(validation.value);
  dbUser.submittedCohortCode = cohortCode;
  const isBootstrapAdmin = dbUser.isSuperAdmin && getAdminEmails().has(dbUser.email);

  const outcome = determineStudentIdOutcome({
    studentRecord: record
      ? {
          id: String(record._id),
          status: record.status,
          linkedUserId: record.linkedUserId ? String(record.linkedUserId) : null,
        }
      : null,
    currentUserId: String(dbUser._id),
    isBootstrapAdmin,
  });

  dbUser.submittedStudentId = validation.value;
  dbUser.studentReviewId = null;
  dbUser.rejectionReason = null;

  if (outcome.outcome === "matched") {
    const cohort = await CohortGroupModel.findById(record?.groupId, { status: 1 }).lean();
    if (!canOnboardIntoCohort(cohort?.status)) {
      dbUser.submittedStudentId = validation.value;
      await dbUser.save();
      return NextResponse.redirect(publicUrl("/onboarding/cohort-closed", request), 303);
    }
    const retroactiveEnabled = await isRetroactiveBillingEnabled();
    const claimed = await claimOnboardingStudentRecord(outcome.studentRecordId, dbUser._id);

    if (!claimed) {
      // Lost the race — someone else linked it, or an admin disabled it, a moment ago.
      dbUser.status = "pending";
      await dbUser.save();
    } else {
      const pendingRetroactiveBilling = retroactiveEnabled
        ? buildPendingRetroactiveBillingIntent({
            groupId: claimed.groupId,
            source: "self_onboarding",
            actor: { userId: String(dbUser._id), email: dbUser.email },
          })
        : null;
      dbUser.status = "active";
      dbUser.studentRecordId = claimed._id;
      dbUser.groupId = claimed.groupId;
      if (pendingRetroactiveBilling) {
        dbUser.set("pendingRetroactiveBilling", pendingRetroactiveBilling);
      }
      await dbUser.save();
      await writeAuditLog({
        actorUserId: String(dbUser._id),
        actorEmail: dbUser.email,
        groupId: claimed.groupId,
        category: "student_record",
        action: "linked",
        entityType: "StudentRecord",
        entityId: claimed._id,
        metadata: { studentId: validation.value, selfServiceOnboarding: true },
      });
      await runPreparedRetroactiveBilling({
        userId: dbUser._id,
        pending: pendingRetroactiveBilling,
      });
    }
  } else if (outcome.outcome === "bootstrap-active") {
    dbUser.status = "active";
    await dbUser.save();
    await writeAuditLog({
      actorUserId: String(dbUser._id),
      actorEmail: dbUser.email,
      category: "onboarding",
      action: "bootstrap_admin_auto_activated",
      entityType: "User",
      entityId: dbUser._id,
      metadata: { submittedStudentId: validation.value },
    });
  } else {
    // no-match or already-linked: both land in the admin pending queue —
    // the admin queue surfaces the already-linked conflict at review time.
    dbUser.status = "pending";
    await dbUser.save();
  }

  await unstable_update({});

  const destination =
    dbUser.status === "active" ? (dbUser.isSuperAdmin || dbUser.isGroupAdmin ? "/admin" : "/dashboard") : "/onboarding/pending";
  const destinationUrl = publicUrl(destination, request);
  if (dbUser.status === "active") {
    destinationUrl.searchParams.set("ok", outcome.outcome === "matched" ? "student-id-linked" : "admin-ready");
  }
  return NextResponse.redirect(destinationUrl, 303);
}
