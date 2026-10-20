import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { getCohortById, getCohortSettings } from "@/lib/cohorts";
import type { StudentRecordStatus, UserStatus } from "@/lib/constants";

export type EligibilityInput = {
  status: UserStatus;
  isSuperAdmin: boolean;
  isGroupAdmin: boolean;
  studentRecordId: unknown;
  studentRecordStatus: StudentRecordStatus | null;
};

/**
 * Requirement §11.5/§12: every active member with a non-disabled linked record
 * is included by default; admins are
 * included only if the setting is on AND they have a linked Student Record
 * (a bootstrap admin auto-activated with no Student Record — see
 * match-student-id.ts's "bootstrap-active" outcome — is never billable).
 */
export function isEligibleForCollection(
  user: EligibilityInput,
  settings: { includeAdminsInCollections: boolean }
): boolean {
  if (user.status !== "active") return false;
  if (user.studentRecordId == null) return false;
  if (user.studentRecordStatus === "disabled") return false;
  if (user.isSuperAdmin || user.isGroupAdmin) return settings.includeAdminsInCollections;
  return true;
}

export type MemberSnapshotEntry = {
  userId: string;
  studentRecordId: string;
  studentId: string;
  name: string;
  email: string;
  balanceSatang: number;
};

/** Queries the current eligible-member set for a new collection's membership snapshot. */
export async function getEligibleMembers(groupId: string): Promise<MemberSnapshotEntry[]> {
  await dbConnect();
  const [cohort, settings] = await Promise.all([getCohortById(groupId), getCohortSettings(groupId)]);
  if (!cohort || cohort.status !== "active") return [];
  const users = await UserModel.find({
    status: "active",
    groupId,
    studentRecordId: { $ne: null },
    ...(settings.includeAdminsInCollections ? {} : { isSuperAdmin: false, isGroupAdmin: false }),
  })
    .populate("studentRecordId", "studentId status groupId")
    .lean();

  const snapshots: MemberSnapshotEntry[] = [];
  for (const user of users) {
    // A dangling reference (linked StudentRecord deleted without clearing
    // User.studentRecordId) makes populate resolve to null — skip rather
    // than crash; such a user has no real studentId to bill against.
    const studentRecord = user.studentRecordId as unknown as {
      _id: unknown;
      studentId: string;
      status: StudentRecordStatus;
      groupId: unknown;
    } | null;
    if (!studentRecord) continue;
    if (String(studentRecord.groupId) !== String(groupId)) continue;
    if (!isEligibleForCollection({
      status: user.status,
      isSuperAdmin: user.isSuperAdmin,
      isGroupAdmin: user.isGroupAdmin,
      studentRecordId: studentRecord._id,
      studentRecordStatus: studentRecord.status,
    }, settings)) continue;

    snapshots.push({
      userId: String(user._id),
      studentRecordId: String(studentRecord._id),
      studentId: studentRecord.studentId,
      name: user.name,
      email: user.email,
      balanceSatang: user.balanceSatang,
    });
  }
  return snapshots;
}
