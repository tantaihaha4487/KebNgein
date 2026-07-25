import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { validateStudentId } from "@/lib/validation/student-id";
import { writeAuditLog } from "@/lib/audit/log";

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === 11000;
}

/** Requirement §10.7: admin approve — may create/link a Student Record, then activate the user. */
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
  const studentIdValidation = validateStudentId(String(formData.get("studentId") ?? ""));
  const fullName = String(formData.get("fullName") ?? "").trim();

  const errorRedirect = (error: string) => {
    const url = new URL("/admin/members", request.url);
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
    try {
      record = await StudentRecordModel.create({
        studentId: studentIdValidation.value,
        fullName: fullName || targetUser.name,
        status: "available",
      });
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      record = await StudentRecordModel.findOne({ studentId: studentIdValidation.value });
    }
  }
  if (!record) return errorRedirect("record-lookup-failed");

  // Atomic conditional claim (not check-then-write): guards against a
  // concurrent approval/self-onboarding race for the same Student Record.
  const claimed = await StudentRecordModel.findOneAndUpdate(
    {
      _id: record._id,
      $or: [{ linkedUserId: null }, { linkedUserId: targetUser._id }],
    },
    { $set: { status: "linked", linkedUserId: targetUser._id } },
    { returnDocument: "after" }
  );
  if (!claimed) return errorRedirect("already-linked");

  // Atomic conditional transition, not check-then-write: guards against a
  // concurrent reject (or a second approve) racing on the same pending user.
  const activatedUser = await UserModel.findOneAndUpdate(
    { _id: targetUser._id, status: "pending" },
    {
      $set: {
        status: "active",
        studentRecordId: claimed._id,
        submittedStudentId: studentIdValidation.value,
        rejectionReason: null,
      },
    },
    { returnDocument: "after" }
  );

  if (!activatedUser) {
    // Lost the race — release the Student Record claim we just took so it
    // isn't left linked to a user who never actually became active.
    await StudentRecordModel.findOneAndUpdate(
      { _id: claimed._id, linkedUserId: targetUser._id },
      { $set: { status: "available", linkedUserId: null } }
    );
    return errorRedirect("not-pending");
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "onboarding",
    action: "user_approved",
    entityType: "User",
    entityId: targetUser._id,
    metadata: { studentId: studentIdValidation.value, studentRecordId: String(claimed._id) },
  });
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "student_record",
    action: "linked",
    entityType: "StudentRecord",
    entityId: claimed._id,
    metadata: { userId: String(targetUser._id), viaApproval: true },
  });

  return NextResponse.redirect(new URL("/admin/members?tab=pending", request.url), 303);
}
