import { cohortsManageMessages as messages } from "@/i18n/messages/th/common/cohorts";
import { formatMessage } from "@/i18n/format-message";

import mongoose, { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel, CohortGroupModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";

function objectId(id: string, label: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new CohortServiceError(formatMessage(messages.notFoundError, { label: `${label}` }), 404);
  return new Types.ObjectId(id);
}

function normalizeNickname(nickname: string | null | undefined): string | null {
  if (nickname == null) return null;
  if (typeof nickname !== "string") throw new CohortServiceError(messages.error);
  const trimmed = nickname.trim();
  return trimmed || null;
}

export async function createCohort(
  input: { cohortCode: string; nickname?: string | null },
  actor: ServiceActor
) {
  if (!/^\d{2}$/.test(input.cohortCode)) {
    throw new CohortServiceError(messages.error2);
  }
  await dbConnect();
  let cohort;
  try {
    cohort = await CohortGroupModel.create({
      cohortCode: input.cohortCode,
      nickname: normalizeNickname(input.nickname),
      status: "active",
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new CohortServiceError(messages.error3, 409);
    throw error;
  }

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: cohort._id,
    category: "cohort",
    action: "cohort_created",
    entityType: "cohort_group",
    entityId: cohort._id,
    metadata: { cohortCode: cohort.cohortCode, nickname: cohort.nickname },
  });
  return cohort.toObject();
}

export async function renameCohort(groupId: string, nickname: string | null, actor: ServiceActor) {
  await dbConnect();
  const id = objectId(groupId, messages.cohort);
  const cohort = await CohortGroupModel.findOneAndUpdate(
    { _id: id },
    { $set: { nickname: normalizeNickname(nickname) } },
    { returnDocument: "after" }
  ).lean();
  if (!cohort) throw new CohortServiceError(messages.notFoundError2, 404);

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: cohort._id,
    category: "cohort",
    action: "cohort_renamed",
    entityType: "cohort_group",
    entityId: cohort._id,
    metadata: { nickname: cohort.nickname },
  });
  return cohort;
}

export type ArchiveCyclePreview = {
  cycleId: string;
  name: string;
  nextRunAt: Date;
};

export async function previewArchiveCohort(groupId: string): Promise<{
  groupId: string;
  cohortCode: string;
  nickname: string | null;
  activeCycles: ArchiveCyclePreview[];
}> {
  await dbConnect();
  const id = objectId(groupId, messages.cohort);
  const cohort = await CohortGroupModel.findById(id, { cohortCode: 1, nickname: 1 }).lean();
  if (!cohort) throw new CohortServiceError(messages.notFoundError2, 404);
  const cycles = await BillingCycleModel.find({ groupId: id, active: true }, { name: 1, nextRunAt: 1 })
    .sort({ nextRunAt: 1, _id: 1 })
    .lean();
  return {
    groupId: String(cohort._id),
    cohortCode: cohort.cohortCode,
    nickname: cohort.nickname ?? null,
    activeCycles: cycles.map((cycle) => ({
      cycleId: String(cycle._id),
      name: cycle.name,
      nextRunAt: cycle.nextRunAt,
    })),
  };
}

export async function archiveCohort(groupId: string, actor: ServiceActor) {
  await dbConnect();
  const id = objectId(groupId, messages.cohort);
  const now = new Date();
  const cohort = await CohortGroupModel.findOneAndUpdate(
    { _id: id, status: "active" },
    { $set: { status: "archived", archivedAt: now, archivedBy: new mongoose.Types.ObjectId(actor.id) } },
    { returnDocument: "after" }
  ).lean();
  if (!cohort) {
    const exists = await CohortGroupModel.exists({ _id: id });
    if (!exists) throw new CohortServiceError(messages.notFoundError2, 404);
    throw new CohortServiceError(messages.error4, 409);
  }

  await BillingCycleModel.updateMany({ groupId: id, active: true }, { $set: { active: false } });
  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: cohort._id,
    category: "cohort",
    action: "cohort_archived",
    entityType: "cohort_group",
    entityId: cohort._id,
    metadata: { archivedAt: now.toISOString() },
  });
  return cohort;
}

export async function unarchiveCohort(groupId: string, actor: ServiceActor) {
  await dbConnect();
  const id = objectId(groupId, messages.cohort);
  const cohort = await CohortGroupModel.findOneAndUpdate(
    { _id: id, status: "archived" },
    { $set: { status: "active", archivedAt: null, archivedBy: null } },
    { returnDocument: "after" }
  ).lean();
  if (!cohort) {
    const exists = await CohortGroupModel.exists({ _id: id });
    if (!exists) throw new CohortServiceError(messages.notFoundError2, 404);
    throw new CohortServiceError(messages.error5, 409);
  }

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: cohort._id,
    category: "cohort",
    action: "cohort_unarchived",
    entityType: "cohort_group",
    entityId: cohort._id,
  });
  return cohort;
}
