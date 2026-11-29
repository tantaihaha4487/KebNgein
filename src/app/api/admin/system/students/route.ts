import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { isValidStudentId, normalizeStudentId } from "@/lib/validation/student-id";
import { deriveCohortCode } from "@/lib/cohorts";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/** Requirement §11.2: admins can manually add a Student Record; studentId must be unique. */
export async function POST(request: Request) {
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

  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const studentId = normalizeStudentId(String(formData.get("studentId") ?? ""));
  const fullName = String(formData.get("fullName") ?? "").trim();
  const nickname = String(formData.get("nickname") ?? "").trim();
  const rosterEmail = String(formData.get("rosterEmail") ?? "").trim();

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/students", request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!isValidStudentId(studentId)) return errorRedirect("invalid-student-id");
  if (!fullName) return errorRedirect("missing-full-name");

  await dbConnect();
  const cohortCode = deriveCohortCode(studentId);
  const cohort = await CohortGroupModel.findOne({ cohortCode }).lean();
  if (!cohort) return errorRedirect("unknown-cohort");
  const existing = await StudentRecordModel.findOne({ studentId }).lean();
  if (existing) return errorRedirect("duplicate-student-id");

  let created;
  try {
    created = await StudentRecordModel.create({
      studentId,
      groupId: cohort._id,
      fullName,
      nickname: nickname || null,
      rosterEmail: rosterEmail || null,
    });
  } catch {
    // Unique-index race: two concurrent creates for the same studentId.
    return errorRedirect("duplicate-student-id");
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: cohort._id,
    category: "student_record",
    action: "created",
    entityType: "StudentRecord",
    entityId: created._id,
    metadata: { studentId },
  });

  return NextResponse.redirect(publicUrl("/admin/system/students", request), 303);
}
