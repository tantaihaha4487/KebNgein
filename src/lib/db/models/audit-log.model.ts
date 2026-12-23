import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { AUDIT_LOG_CATEGORIES } from "@/lib/constants";

const auditLogSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", default: null, index: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorEmail: { type: String, required: true },
    category: { type: String, enum: AUDIT_LOG_CATEGORIES, required: true, index: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.Mixed, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ groupId: 1, category: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1 });
auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ category: 1, createdAt: -1, _id: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;

export const AuditLogModel: Model<AuditLogDoc> =
  (models.AuditLog as Model<AuditLogDoc>) || model<AuditLogDoc>("AuditLog", auditLogSchema);
