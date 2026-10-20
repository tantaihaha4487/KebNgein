import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { STUDENT_RECORD_STATUSES } from "@/lib/constants";

const studentRecordSchema = new Schema(
  {
    studentId: { type: String, required: true, unique: true, index: true },
    fullName: { type: String, required: true },
    nickname: { type: String, default: null },
    rosterEmail: { type: String, default: null },
    cohortOverrideGroupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", default: null },
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    status: { type: String, enum: STUDENT_RECORD_STATUSES, default: "available" },
    linkedUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

// A plain `sparse: true` index only excludes documents where the field is
// *absent* — but this field is explicitly set to `null` (never omitted) by
// default and by the unlink path, so a sparse index would still collide
// every unlinked record on the same `null` key. A partial index scoped to
// actual ObjectId values enforces uniqueness only among real links.
studentRecordSchema.index(
  { linkedUserId: 1 },
  { unique: true, partialFilterExpression: { linkedUserId: { $type: "objectId" } } }
);

export type StudentRecordDoc = InferSchemaType<typeof studentRecordSchema>;

export const StudentRecordModel: Model<StudentRecordDoc> =
  (models.StudentRecord as Model<StudentRecordDoc>) ||
  model<StudentRecordDoc>("StudentRecord", studentRecordSchema);
