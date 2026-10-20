import { connectE2eDb, ensureTestCohortForStudentId } from "./db";
import { StudentRecordModel } from "@/lib/db/models";
import mongoose from "mongoose";

async function groupIdForStudent(studentId: string): Promise<mongoose.Types.ObjectId> {
  const groupId = await ensureTestCohortForStudentId(studentId);
  return new mongoose.Types.ObjectId(groupId);
}

export async function createAvailableStudentRecord(input: {
  studentId: string;
  fullName: string;
  /** Roster email column — the admin link dialog preselects the record matching a user's email. */
  rosterEmail?: string;
}): Promise<string> {
  await connectE2eDb();
  const record = await StudentRecordModel.create({
    studentId: input.studentId,
    groupId: await groupIdForStudent(input.studentId),
    fullName: input.fullName,
    rosterEmail: input.rosterEmail ?? null,
    status: "available",
  });
  return String(record._id);
}

/** Fakes a "linked" record (no real User needed) to test studentId-lock UI/API behavior. */
export async function createLinkedStudentRecord(input: { studentId: string; fullName: string }): Promise<void> {
  await connectE2eDb();
  await StudentRecordModel.create({
    studentId: input.studentId,
    groupId: await groupIdForStudent(input.studentId),
    fullName: input.fullName,
    status: "linked",
    linkedUserId: new mongoose.Types.ObjectId(),
  });
}

export async function deleteStudentRecord(studentId: string): Promise<void> {
  await connectE2eDb();
  await StudentRecordModel.deleteOne({ studentId });
}
