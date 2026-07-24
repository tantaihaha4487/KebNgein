import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { STUDENT_RECORD_STATUSES } from "@/lib/constants";

const studentRecordSchema = new Schema(
  {
    studentId: { type: String, required: true, unique: true, index: true },
    fullName: { type: String, required: true },
    nickname: { type: String, default: null },
    rosterEmail: { type: String, default: null },
    status: { type: String, enum: STUDENT_RECORD_STATUSES, default: "available" },
    linkedUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      unique: true,
      sparse: true,
    },
  },
  { timestamps: true }
);

export type StudentRecordDoc = InferSchemaType<typeof studentRecordSchema>;

export const StudentRecordModel: Model<StudentRecordDoc> =
  (models.StudentRecord as Model<StudentRecordDoc>) ||
  model<StudentRecordDoc>("StudentRecord", studentRecordSchema);
