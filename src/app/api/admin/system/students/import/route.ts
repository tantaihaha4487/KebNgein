import { apiAdminSystemStudentsImportRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";
import { formatMessage } from "@/i18n/format-message";

import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { CSV_IMPORT_MAX_BYTES, validateCsvCohortAssignments, validateCsvImport, type CsvImportRowError } from "@/lib/validation/csv-import";
import { deriveCohortCode } from "@/lib/cohorts";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

type ImportFailureStage = "read_file" | "validate_csv" | "validate_cohort" | "duplicate_student" | "write_records";

async function auditImportFailure(
  admin: { id: string; email?: string | null },
  stage: ImportFailureStage,
  errorCount?: number,
) {
  try {
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId: null,
      category: "import_export",
      action: "students_import_failed",
      entityType: "StudentRecord",
      metadata: { stage, ...(errorCount === undefined ? {} : { errorCount }) },
    });
  } catch {
    // Preserve the original failure and never log the file or error contents.
    console.error("Failed to audit a student CSV import failure");
  }
}

/**
 * Requirement §11.3: CSV import is all-or-nothing — every row (including
 * against existing DB studentIds) is validated before anything is written.
 */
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

  const bodyRead = await readFormBody(request, CSV_IMPORT_MAX_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
  if (!bodyRead.ok) {
    await auditImportFailure(admin, "read_file");
    const error = await bodyRead.response.json() as { error: string };
    return NextResponse.json({ errors: [{ row: 0, message: error.error }] }, { status: bodyRead.response.status });
  }
  const formData = bodyRead.value;
  const file = formData.get("file");
  if (!(file instanceof File)) {
    await auditImportFailure(admin, "read_file");
    return NextResponse.json({ errors: [{ row: 0, message: messages.pleaseMessage }] }, { status: 400 });
  }

  if (file.size > CSV_IMPORT_MAX_BYTES) {
    await auditImportFailure(admin, "read_file");
    return NextResponse.json({ errors: [{ row: 0, message: messages.message }] }, { status: 413 });
  }
  let csvText: string;
  try {
    csvText = await file.text();
  } catch (error) {
    await auditImportFailure(admin, "read_file");
    throw error;
  }
  const parsed = validateCsvImport(csvText);
  if (!parsed.ok) {
    await auditImportFailure(admin, "validate_csv", parsed.errors.length);
    return NextResponse.json({ errors: parsed.errors }, { status: 400 });
  }

  await dbConnect();
  const studentIds = parsed.rows.map((row) => row.studentId);
  const cohortCodes = [...new Set(studentIds.map(deriveCohortCode))];
  const cohorts = await CohortGroupModel.find({ cohortCode: { $in: cohortCodes } }).lean();
  const cohortByCode = new Map(cohorts.map((cohort) => [cohort.cohortCode, cohort]));
  const cohortErrors = validateCsvCohortAssignments(parsed.rows, new Set(cohortByCode.keys())).map((error) => {
    const studentId = parsed.rows[error.row - 2]?.studentId ?? "";
    const cohortCode = deriveCohortCode(studentId);
    return { ...error, message: formatMessage(messages.message2, { cohortCode: `${cohortCode}` }) };
  });
  if (cohortErrors.length > 0) {
    await auditImportFailure(admin, "validate_cohort", cohortErrors.length);
    return NextResponse.json({ errors: cohortErrors }, { status: 400 });
  }
  const existingRecords = await StudentRecordModel.find({ studentId: { $in: studentIds } })
    .select("studentId")
    .lean();

  if (existingRecords.length > 0) {
    const existingIds = new Set(existingRecords.map((r) => r.studentId));
    const errors: CsvImportRowError[] = parsed.rows
      .map((row, index) => ({ row: index + 2, studentId: row.studentId }))
      .filter(({ studentId }) => existingIds.has(studentId))
      .map(({ row, studentId }) => ({ row, message: formatMessage(messages.message3, { studentId: `${studentId}` }) }));
    await auditImportFailure(admin, "duplicate_student", errors.length);
    return NextResponse.json({ errors }, { status: 400 });
  }

  try {
    await StudentRecordModel.insertMany(
      parsed.rows.map((row) => ({
        studentId: row.studentId,
        groupId: cohortByCode.get(deriveCohortCode(row.studentId))!._id,
        fullName: row.fullName,
        nickname: row.nickname,
        rosterEmail: row.rosterEmail,
      })),
      { ordered: true }
    );
  } catch (error) {
    await auditImportFailure(admin, "write_records");
    throw error;
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    metadata: { count: parsed.rows.length, cohortCodes },
    category: "import_export",
    action: "students_imported",
    entityType: "StudentRecord",
  });

  return NextResponse.json({ ok: true, count: parsed.rows.length });
}
