import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import {
  NOTIFICATION_JOB_TYPES,
  NOTIFICATION_JOB_STATUSES,
  NOTIFICATION_MAX_ATTEMPTS,
} from "@/lib/constants";

const notificationJobSchema = new Schema(
  {
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "CohortGroup",
      index: true,
      required(this: { type: string }) {
        return this.type !== "student_review";
      },
    },
    type: { type: String, enum: NOTIFICATION_JOB_TYPES, required: true },
    status: { type: String, enum: NOTIFICATION_JOB_STATUSES, default: "queued" },
    recipientEmail: { type: String, required: true },
    recipientUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    collectionId: { type: Schema.Types.ObjectId, ref: "Collection", default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
    templateData: { type: Schema.Types.Mixed, default: {} },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: NOTIFICATION_MAX_ATTEMPTS },
    lastError: { type: String, default: null },
    providerMessageId: { type: String, default: null },
    scheduledFor: { type: Date, default: () => new Date() },
    leaseExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationJobSchema.index({ groupId: 1, status: 1, scheduledFor: 1 });
notificationJobSchema.index(
  { groupId: 1, paymentId: 1, type: 1 },
  { unique: true, partialFilterExpression: { type: "collection_notice" } }
);

export type NotificationJobDoc = InferSchemaType<typeof notificationJobSchema>;

export const NotificationJobModel: Model<NotificationJobDoc> =
  (models.NotificationJob as Model<NotificationJobDoc>) ||
  model<NotificationJobDoc>("NotificationJob", notificationJobSchema);
