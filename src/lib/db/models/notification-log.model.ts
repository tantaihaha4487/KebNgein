import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const notificationLogSchema = new Schema(
  {
    notificationJobId: {
      type: Schema.Types.ObjectId,
      ref: "NotificationJob",
      required: true,
      index: true,
    },
    attemptNumber: { type: Number, required: true },
    status: { type: String, enum: ["sent", "failed"], required: true },
    providerMessageId: { type: String, default: null },
    errorMessage: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export type NotificationLogDoc = InferSchemaType<typeof notificationLogSchema>;

export const NotificationLogModel: Model<NotificationLogDoc> =
  (models.NotificationLog as Model<NotificationLogDoc>) ||
  model<NotificationLogDoc>("NotificationLog", notificationLogSchema);
