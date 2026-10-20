export type CohortAccessUser = {
  id: string;
  status: string;
  isSuperAdmin: boolean;
  isGroupAdmin: boolean;
  groupId: string | null;
};

export function canAccessSlipForCohort(
  user: CohortAccessUser,
  ownerUserId: string,
  groupId: string
): boolean {
  return String(ownerUserId) === user.id || (
    user.status === "active" && (
      user.isSuperAdmin || (user.isGroupAdmin && user.groupId === groupId)
    )
  );
}

export function canAccessReceiptForCohort(user: CohortAccessUser, groupId: string): boolean {
  return user.status === "active" && (user.isSuperAdmin || user.groupId === groupId);
}
