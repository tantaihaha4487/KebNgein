import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import { resolveEffectiveGroupId } from "@/lib/cohorts";
import { writeAuditLog } from "@/lib/audit/log";
import { isValidStudentId, normalizeStudentId } from "@/lib/validation/student-id";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/**
 * Requirement §11.2: edit a Student Record. Linked records must not have
 * their studentId changed (would break identity history) — only unlinked
 * ("available") records may have studentId edited.
 */
export async function POST(request: Request, { params }: { params: Promise<{ studentRecordId: string }> }) {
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

  const { studentRecordId } = await params;
  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const fullName = String(formData.get("fullName") ?? "").trim();
  const nickname = String(formData.get("nickname") ?? "").trim();
  const rosterEmail = String(formData.get("rosterEmail") ?? "").trim();
  const studentIdInput = formData.get("studentId");

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/students", request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!fullName) return errorRedirect("missing-full-name");

  await dbConnect();
  const record = await StudentRecordModel.findById(studentRecordId);
  if (!record) return errorRedirect("not-found");

  const changedFields: string[] = [];

  if (studentIdInput !== null && record.status !== "linked") {
    const nextStudentId = normalizeStudentId(String(studentIdInput));
    if (!isValidStudentId(nextStudentId)) return errorRedirect("invalid-student-id");
    if (nextStudentId !== record.studentId) {
      const existing = await StudentRecordModel.findOne({
        studentId: nextStudentId,
        _id: { $ne: record._id },
      }).lean();
      if (existing) return errorRedirect("duplicate-student-id");
      const cohort = await CohortGroupModel.findOne({ cohortCode: nextStudentId.slice(0, 2) }).lean();
      if (!cohort) return errorRedirect("unknown-cohort");
      record.studentId = nextStudentId;
      record.groupId = await resolveEffectiveGroupId({
        studentId: nextStudentId,
        cohortOverrideGroupId: record.cohortOverrideGroupId,
      });
      changedFields.push("studentId");
    }
  }

  if (fullName !== record.fullName) {
    record.fullName = fullName;
    changedFields.push("fullName");
  }
  const nextNickname = nickname || null;
  if (nextNickname !== record.nickname) {
    record.nickname = nextNickname;
    changedFields.push("nickname");
  }
  const nextRosterEmail = rosterEmail || null;
  if (nextRosterEmail !== record.rosterEmail) {
    record.rosterEmail = nextRosterEmail;
    changedFields.push("rosterEmail");
  }

  if (changedFields.length > 0) {
    await record.save();
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId: record.groupId,
      category: "student_record",
      action: "updated",
      entityType: "StudentRecord",
      entityId: record._id,
      metadata: { changedFields },
    });
  }

  return NextResponse.redirect(publicUrl("/admin/system/students", request), 303);
}
