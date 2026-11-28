import mongoose, { type Types } from "mongoose";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { dbConnect } from "@/lib/db/connect";
import { AuditLogModel } from "@/lib/db/models";
import type { AuditLogCategory } from "@/lib/constants";

export type AuditLogEntry = {
  operationId?: Types.ObjectId | string;
  occurredAt?: Date;
  actorUserId: string | null;
  actorEmail: string;
  groupId?: Types.ObjectId | string | null;
  category: AuditLogCategory;
  action: string;
  entityType: string;
  entityId?: unknown;
  metadata?: Record<string, unknown>;
};

/** Never pass secrets, OAuth tokens, raw slip bytes, or API keys in `metadata`. */
export async function writeAuditLog(entry: AuditLogEntry): Promise<void> {
  await dbConnect();
  const row = {
    actorUserId: entry.actorUserId,
    actorEmail: entry.actorEmail,
    groupId: entry.groupId ? new mongoose.Types.ObjectId(String(entry.groupId)) : null,
    category: entry.category,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
    ...(entry.occurredAt ? { createdAt: entry.occurredAt } : {}),
  };
  if (!entry.operationId) {
    await AuditLogModel.create(row);
    return;
  }
  const id = new mongoose.Types.ObjectId(String(entry.operationId));
  try {
    await AuditLogModel.updateOne({ _id: id }, { $setOnInsert: row }, { upsert: true, ...(entry.occurredAt ? { timestamps: false } : {}) });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
  const existing = await AuditLogModel.findById(id).lean();
  if (!existing || existing.action !== row.action || existing.category !== row.category ||
      existing.entityType !== row.entityType || String(existing.entityId) !== String(row.entityId) ||
      String(existing.actorUserId) !== String(row.actorUserId) || existing.actorEmail !== row.actorEmail ||
      String(existing.groupId) !== String(row.groupId)) {
    throw new Error("Audit operation id was reused for different input");
  }
}
