import type { StudentRecordStatus } from "@/lib/constants";

export type StudentRecordLookup = {
  id: string;
  status: StudentRecordStatus;
  linkedUserId: string | null;
};

export type StudentIdMatchOutcome =
  | { outcome: "matched"; studentRecordId: string }
  | { outcome: "already-linked" }
  | { outcome: "no-match" }
  | { outcome: "bootstrap-active" };

export function canOnboardIntoCohort(status: "active" | "archived" | null | undefined): boolean {
  return status === "active";
}

/**
 * Pure decision logic for requirement §10.4-§10.6 + the §8.1 bootstrap-admin
 * carve-out (auto-activate a first admin even with no Student Record yet, so
 * there's no other admin around to approve them). Kept DB-free so the
 * matched/no-match/already-linked/bootstrap branches are unit-testable
 * without a Mongo connection.
 */
export function determineStudentIdOutcome(params: {
  studentRecord: StudentRecordLookup | null;
  currentUserId: string;
  isBootstrapAdmin: boolean;
}): StudentIdMatchOutcome {
  const { studentRecord, currentUserId, isBootstrapAdmin } = params;

  // Disabled records are treated as unavailable, same as no record at all.
  if (!studentRecord || studentRecord.status === "disabled") {
    return isBootstrapAdmin ? { outcome: "bootstrap-active" } : { outcome: "no-match" };
  }

  if (studentRecord.linkedUserId && studentRecord.linkedUserId !== currentUserId) {
    return { outcome: "already-linked" };
  }

  return { outcome: "matched", studentRecordId: studentRecord.id };
}
