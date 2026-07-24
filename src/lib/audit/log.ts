import { dbConnect } from "@/lib/db/connect";
import { AuditLogModel } from "@/lib/db/models";
import type { AuditLogCategory } from "@/lib/constants";

export type AuditLogEntry = {
  actorUserId: string | null;
  actorEmail: string;
  category: AuditLogCategory;
  action: string;
  entityType: string;
  entityId?: unknown;
  metadata?: Record<string, unknown>;
};

/** Never pass secrets, OAuth tokens, raw slip bytes, or API keys in `metadata`. */
export async function writeAuditLog(entry: AuditLogEntry): Promise<void> {
  await dbConnect();
  await AuditLogModel.create({
    actorUserId: entry.actorUserId,
    actorEmail: entry.actorEmail,
    category: entry.category,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
  });
}
