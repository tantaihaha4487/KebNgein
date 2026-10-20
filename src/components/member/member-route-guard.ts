export function shouldRedirectSuperAdminWithoutStudentRecord(user: {
  isSuperAdmin: boolean;
  studentRecordId: string | null;
}): boolean {
  return user.isSuperAdmin && user.studentRecordId === null;
}
