import { studentsRegRosterImportMessages as messages } from "@/i18n/messages/th/common/students";
import { formatMessage } from "@/i18n/format-message";

import { writeAuditLog } from "@/lib/audit/log";
import { deriveCohortCode } from "@/lib/cohorts/label";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import type { RegRosterError, RegRosterRow } from "@/lib/validation/reg-roster";

export type RegRosterPlanRow = Pick<RegRosterRow, "row" | "studentId" | "fullName" | "statusCode" | "statusLabel">;

export type RegRosterPlan = {
  cohortCodes: string[];
  toCreate: RegRosterPlanRow[];
  existing: RegRosterPlanRow[];
  notEnrolled: RegRosterPlanRow[];
};

export type RegRosterPlanResult = { ok: true; plan: RegRosterPlan } | { ok: false; errors: RegRosterError[] };

const pick = ({ row, studentId, fullName, statusCode, statusLabel }: RegRosterRow): RegRosterPlanRow => ({
  row,
  studentId,
  fullName,
  statusCode,
  statusLabel,
});

/**
 * Sorts a parsed REG roster into new, already-registered, and not-enrolled
 * students. Unlike CSV import (§11.3), an existing student ID is skipped rather
 * than rejecting the file, so a fresh REG download can be imported again. A
 * missing cohort still rejects the whole file (§35.10).
 */
export async function planRegRosterImport(rows: RegRosterRow[]): Promise<RegRosterPlanResult> {
  await dbConnect();
  const notEnrolled = rows.filter((row) => !row.enrolled).map(pick);
  const enrolled = rows.filter((row) => row.enrolled);

  const cohortCodes = [...new Set(enrolled.map((row) => deriveCohortCode(row.studentId)))].sort();
  const cohorts = await CohortGroupModel.find({ cohortCode: { $in: cohortCodes } }).select("cohortCode").lean();
  const knownCodes = new Set(cohorts.map((cohort) => cohort.cohortCode));
  const missing = cohortCodes.filter((code) => !knownCodes.has(code));
  if (missing.length > 0) {
    return {
      ok: false,
      errors: missing.map((code) => ({ row: 0, message: formatMessage(messages.message, { code: `${code}` }) })),
    };
  }

  const existingIds = new Set(
    (
      await StudentRecordModel.find({ studentId: { $in: enrolled.map((row) => row.studentId) } })
        .select("studentId")
        .lean()
    ).map((record) => record.studentId)
  );

  return {
    ok: true,
    plan: {
      cohortCodes,
      toCreate: enrolled.filter((row) => !existingIds.has(row.studentId)).map(pick),
      existing: enrolled.filter((row) => existingIds.has(row.studentId)).map(pick),
      notEnrolled,
    },
  };
}

function isDuplicateKeyOnly(err: unknown): err is { writeErrors?: unknown[]; insertedDocs?: unknown[] } {
  if (typeof err !== "object" || err === null) return false;
  const writeErrors = (err as { writeErrors?: Array<{ code?: number; err?: { code?: number } }> }).writeErrors;
  if (!Array.isArray(writeErrors) || writeErrors.length === 0) return (err as { code?: number }).code === 11000;
  return writeErrors.every((e) => (e.code ?? e.err?.code) === 11000);
}

export type RegRosterCommitResult = { created: number; existing: number; notEnrolled: number };

/**
 * Re-plans from the file on the server (never trusting a client preview) and
 * inserts only new students. A record created concurrently between plan and
 * insert hits the unique `studentId` index and is counted as existing.
 */
export async function commitRegRosterImport(
  plan: RegRosterPlan,
  actor: { id: string; email: string }
): Promise<RegRosterCommitResult> {
  await dbConnect();
  const cohorts = await CohortGroupModel.find({ cohortCode: { $in: plan.cohortCodes } }).select("cohortCode").lean();
  const groupIdByCode = new Map(cohorts.map((cohort) => [cohort.cohortCode, cohort._id]));

  let created = plan.toCreate.length;
  if (plan.toCreate.length > 0) {
    try {
      await StudentRecordModel.insertMany(
        plan.toCreate.map((row) => ({
          studentId: row.studentId,
          groupId: groupIdByCode.get(deriveCohortCode(row.studentId))!,
          fullName: row.fullName,
        })),
        { ordered: false }
      );
    } catch (err) {
      if (!isDuplicateKeyOnly(err)) throw err;
      const raced = (err as { writeErrors?: unknown[] }).writeErrors?.length ?? 1;
      created -= raced;
    }
  }
  const existing = plan.existing.length + (plan.toCreate.length - created);

  if (created > 0) {
    await writeAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      groupId: plan.cohortCodes.length === 1 ? groupIdByCode.get(plan.cohortCodes[0]) : null,
      metadata: {
        source: "reg_roster",
        count: created,
        cohortCodes: plan.cohortCodes,
        skippedExisting: existing,
        skippedNotEnrolled: plan.notEnrolled.length,
      },
      category: "import_export",
      action: "students_imported",
      entityType: "StudentRecord",
    });
  }

  return { created, existing, notEnrolled: plan.notEnrolled.length };
}
