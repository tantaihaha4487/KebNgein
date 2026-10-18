import type { Types } from "mongoose";
import { StudentRecordModel } from "@/lib/db/models";

/**
 * Atomic conditional claim, not check-then-write: two concurrent submissions racing
 * for the same record must not both "win" it, and a record an admin disables after
 * the caller's read must stay disabled rather than be flipped back to "linked".
 */
export function claimOnboardingStudentRecord(studentRecordId: string, userId: Types.ObjectId) {
  return StudentRecordModel.findOneAndUpdate(
    {
      _id: studentRecordId,
      status: { $ne: "disabled" },
      $or: [{ linkedUserId: null }, { linkedUserId: userId }],
    },
    { $set: { status: "linked", linkedUserId: userId } },
    { returnDocument: "after" }
  );
}
