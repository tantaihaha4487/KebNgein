import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";

export async function linkStudentRecord(userId: string, studentRecordId: string) {
  await dbConnect();
  const user = await UserModel.findById(userId, { status: 1, studentRecordId: 1, groupId: 1 }).lean();
  if (!user || user.status !== "active") return { ok: false, error: "not-active" } as const;
  if (user.studentRecordId) return { ok: false, error: "already-has-student-record" } as const;

  // Only acquire a new exclusive claim. Adopting another request's same-user
  // claim would let a losing request release a successful link's ownership.
  const claimed = await StudentRecordModel.findOneAndUpdate(
    { _id: studentRecordId, status: { $ne: "disabled" }, linkedUserId: null },
    { $set: { status: "linked", linkedUserId: user._id } },
    { returnDocument: "after" }
  ).catch((error: unknown) => {
    // The unique linkedUserId index also arbitrates different-record races.
    if (isDuplicateKeyError(error)) return null;
    throw error;
  });
  if (!claimed) return { ok: false, error: "student-record-unavailable" } as const;

  const linked = await UserModel.findOneAndUpdate(
    { _id: user._id, status: "active", studentRecordId: null },
    { $set: { studentRecordId: claimed._id, submittedStudentId: claimed.studentId, groupId: claimed.groupId, isGroupAdmin: false } },
    { returnDocument: "after" }
  );
  if (!linked) {
    await StudentRecordModel.findOneAndUpdate(
      { _id: claimed._id, status: "linked", linkedUserId: user._id },
      { $set: { status: "available", linkedUserId: null } }
    );
    return { ok: false, error: "already-has-student-record" } as const;
  }
  return { ok: true, record: claimed } as const;
}
