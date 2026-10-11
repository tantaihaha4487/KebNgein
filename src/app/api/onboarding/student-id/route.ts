import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { AuthorizationError, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { validateStudentId } from "@/lib/validation/student-id";
import { determineStudentIdOutcome } from "@/lib/onboarding/match-student-id";
import { writeAuditLog } from "@/lib/audit/log";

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
    const url = new URL("/onboarding/student-id", request.url);
    url.searchParams.set("error", "invalid");
    return NextResponse.redirect(url, 303);
  }

  await dbConnect();
  const dbUser = await UserModel.findById(sessionUser.id);
  if (!dbUser) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Only onboarding/rejected users may (re)submit — active/pending users
  // re-hitting this endpoint (stale tab, replayed form) are just bounced home.
  if (dbUser.status !== "onboarding" && dbUser.status !== "rejected") {
    return NextResponse.redirect(new URL("/", request.url), 303);
  }
  if (!dbUser.pdpaConsentAt) {
    return NextResponse.redirect(new URL("/onboarding", request.url), 303);
  }

  const record = await StudentRecordModel.findOne({ studentId: validation.value });
  const isBootstrapAdmin = dbUser.role === "admin" && getAdminEmails().has(dbUser.email);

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
  dbUser.rejectionReason = null;

  if (outcome.outcome === "matched") {
    // Atomic conditional claim, not check-then-write: two concurrent
    // submissions racing for the same record must not both "win" it.
    const claimed = await StudentRecordModel.findOneAndUpdate(
      {
        _id: outcome.studentRecordId,
        $or: [{ linkedUserId: null }, { linkedUserId: dbUser._id }],
      },
      { $set: { status: "linked", linkedUserId: dbUser._id } },
      { returnDocument: "after" }
    );

    if (!claimed) {
      // Lost the race — someone else linked it a moment ago.
      dbUser.status = "pending";
      await dbUser.save();
    } else {
      dbUser.status = "active";
      dbUser.studentRecordId = claimed._id;
      await dbUser.save();
      await writeAuditLog({
        actorUserId: String(dbUser._id),
        actorEmail: dbUser.email,
        category: "student_record",
        action: "linked",
        entityType: "StudentRecord",
        entityId: claimed._id,
        metadata: { studentId: validation.value, selfServiceOnboarding: true },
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
    dbUser.status === "active" ? (dbUser.role === "admin" ? "/admin" : "/dashboard") : "/onboarding/pending";
  return NextResponse.redirect(new URL(destination, request.url), 303);
}
