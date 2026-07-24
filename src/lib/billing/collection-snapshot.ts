import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import type { UserRole, UserStatus } from "@/lib/constants";

export type EligibilityInput = {
  status: UserStatus;
  role: UserRole;
  studentRecordId: unknown;
};

/**
 * Requirement §12: every active member is included by default; admins are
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
  if (user.role === "admin") return settings.includeAdminsInCollections;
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
export async function getEligibleMembers(): Promise<MemberSnapshotEntry[]> {
  await dbConnect();
  const settings = await getSettings();

  const roleFilter: { role?: UserRole } = settings.includeAdminsInCollections ? {} : { role: "member" };
  const users = await UserModel.find({
    status: "active",
    studentRecordId: { $ne: null },
    ...roleFilter,
  })
    .populate("studentRecordId", "studentId")
    .lean();

  const snapshots: MemberSnapshotEntry[] = [];
  for (const user of users) {
    // A dangling reference (linked StudentRecord deleted without clearing
    // User.studentRecordId) makes populate resolve to null — skip rather
    // than crash; such a user has no real studentId to bill against.
    const studentRecord = user.studentRecordId as unknown as { _id: unknown; studentId: string } | null;
    if (!studentRecord) continue;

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
