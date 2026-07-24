import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { validateCsvImport, type CsvImportRowError } from "@/lib/validation/csv-import";

/**
 * Requirement §11.3: CSV import is all-or-nothing — every row (including
 * against existing DB studentIds) is validated before anything is written.
 */
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ errors: [{ row: 0, message: "กรุณาเลือกไฟล์ CSV" }] }, { status: 400 });
  }

  const csvText = await file.text();
  const parsed = validateCsvImport(csvText);
  if (!parsed.ok) {
    return NextResponse.json({ errors: parsed.errors }, { status: 400 });
  }

  await dbConnect();
  const studentIds = parsed.rows.map((row) => row.studentId);
  const existingRecords = await StudentRecordModel.find({ studentId: { $in: studentIds } })
    .select("studentId")
    .lean();

  if (existingRecords.length > 0) {
    const existingIds = new Set(existingRecords.map((r) => r.studentId));
    const errors: CsvImportRowError[] = parsed.rows
      .map((row, index) => ({ row: index + 2, studentId: row.studentId }))
      .filter(({ studentId }) => existingIds.has(studentId))
      .map(({ row, studentId }) => ({ row, message: `รหัสนักศึกษามีอยู่ในระบบแล้ว: ${studentId}` }));
    return NextResponse.json({ errors }, { status: 400 });
  }

  await StudentRecordModel.insertMany(
    parsed.rows.map((row) => ({
      studentId: row.studentId,
      fullName: row.fullName,
      nickname: row.nickname,
      rosterEmail: row.rosterEmail,
    })),
    { ordered: true }
  );

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "import_export",
    action: "students_imported",
    entityType: "StudentRecord",
    metadata: { count: parsed.rows.length },
  });

  return NextResponse.json({ ok: true, count: parsed.rows.length });
}
