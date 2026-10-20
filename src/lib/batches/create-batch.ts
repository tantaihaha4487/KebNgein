import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import {
  CohortGroupModel,
  CollectionBatchModel,
  CollectionModel,
  UserModel,
  type CollectionDoc,
} from "@/lib/db/models";
import { createCollectionWithPayments } from "@/lib/billing/create-collection";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { writeAuditLog } from "@/lib/audit/log";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";

export type BatchInput = {
  title: string;
  reason: string;
  amountPerMemberSatang: number;
  dueDate: Date;
  /** Omit to use all active cohorts. Supply the returned batchId to resume a partial attempt. */
  groupIds?: string[];
  batchId?: string;
};

export type BatchPreview = {
  cohorts: Array<{
    groupId: string;
    cohortCode: string;
    memberCount: number;
    expectedTotalSatang: number;
  }>;
  grandTotalSatang: number;
};

function normalizeFields(input: BatchInput) {
  const title = input.title.trim();
  const reason = input.reason.trim();
  if (!title) throw new CohortServiceError("กรุณาระบุชื่อรายการ");
  if (!reason) throw new CohortServiceError("กรุณาระบุเหตุผล");
  if (!Number.isSafeInteger(input.amountPerMemberSatang) || input.amountPerMemberSatang < 1) {
    throw new CohortServiceError("จำนวนเงินต้องเป็นจำนวนสตางค์เต็มและมากกว่า 0");
  }
  if (!(input.dueDate instanceof Date) || Number.isNaN(input.dueDate.getTime())) {
    throw new CohortServiceError("กำหนดชำระเงินไม่ถูกต้อง");
  }
  return { title, reason, amountPerMemberSatang: input.amountPerMemberSatang, dueDate: input.dueDate };
}

async function resolveCohorts(groupIds?: string[]) {
  await dbConnect();
  if (groupIds === undefined) {
    const active = await CohortGroupModel.find({ status: "active" }).sort({ cohortCode: 1 }).lean();
    if (active.length === 0) throw new CohortServiceError("ไม่มีรุ่นที่เปิดใช้งานสำหรับสร้างรายการนี้", 409);
    return active;
  }
  if (groupIds.length === 0) throw new CohortServiceError("เลือกรุ่นอย่างน้อย 1 รุ่น");
  if (new Set(groupIds).size !== groupIds.length) throw new CohortServiceError("เลือกรุ่นซ้ำกันไม่ได้");
  if (groupIds.some((id) => !Types.ObjectId.isValid(id))) throw new CohortServiceError("มีรหัสรุ่นไม่ถูกต้อง");

  const cohorts = await CohortGroupModel.find({ _id: { $in: groupIds.map((id) => new Types.ObjectId(id)) } })
    .sort({ cohortCode: 1 })
    .lean();
  if (cohorts.length !== groupIds.length) throw new CohortServiceError("ไม่พบรุ่นที่เลือก", 404);
  if (cohorts.some((cohort) => cohort.status !== "active")) {
    throw new CohortServiceError("เลือกรุ่นที่ปิดการใช้งานแล้วไม่ได้", 409);
  }
  return cohorts;
}

async function makePreview(input: BatchInput, groupIds?: string[]): Promise<BatchPreview> {
  const fields = normalizeFields(input);
  const cohorts = await resolveCohorts(groupIds);
  const rows = await Promise.all(cohorts.map(async (cohort) => {
    const members = await getEligibleMembers(String(cohort._id));
    return {
      groupId: String(cohort._id),
      cohortCode: cohort.cohortCode,
      memberCount: members.length,
      expectedTotalSatang: members.length * fields.amountPerMemberSatang,
    };
  }));
  if (rows.some((row) => !Number.isSafeInteger(row.expectedTotalSatang))) {
    throw new CohortServiceError("ยอดรวมของรุ่นใดรุ่นหนึ่งเกินขอบเขตที่ระบบรองรับ");
  }
  const grandTotalSatang = rows.reduce((sum, row) => sum + row.expectedTotalSatang, 0);
  if (!Number.isSafeInteger(grandTotalSatang)) throw new CohortServiceError("ยอดรวมเกินขอบเขตที่ระบบรองรับ");
  return { cohorts: rows, grandTotalSatang };
}

export async function previewBatch(input: BatchInput): Promise<BatchPreview> {
  return makePreview(input, input.groupIds);
}

function stableAuditId(value: string): Types.ObjectId {
  return new Types.ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));
}

async function persistedActor(userId: unknown, fallback: ServiceActor): Promise<ServiceActor> {
  const id = userId ? String(userId) : fallback.id;
  const user = await UserModel.findById(id, { email: 1 }).lean();
  return { id, email: user?.email ?? fallback.email };
}

function idsMatch(left: Types.ObjectId[], right: string[]): boolean {
  const a = left.map(String).sort();
  const b = right.map(String).sort();
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export type CreateBatchResult = {
  batchId: string;
  collectionIds: string[];
  createdCollectionIds: string[];
  skippedCollectionIds: string[];
};

export class BatchCreationError extends CohortServiceError {
  constructor(public readonly batchId: string, public readonly operationError: unknown) {
    super(`สร้างรายการชุดได้บางส่วน รหัส ${batchId} กรุณาตรวจสอบก่อนดำเนินการซ้ำ`, 409);
    this.name = "BatchCreationError";
  }
}

export async function createBatch(input: BatchInput, actor: ServiceActor): Promise<CreateBatchResult> {
  await dbConnect();
  const fields = normalizeFields(input);
  let batch;
  let groupIds: string[];

  if (input.batchId !== undefined) {
    if (!Types.ObjectId.isValid(input.batchId)) throw new CohortServiceError("ไม่พบรายการชุดนี้", 404);
    batch = await CollectionBatchModel.findById(input.batchId).lean();
    if (!batch) throw new CohortServiceError("ไม่พบรายการชุดนี้", 404);
    if (
      batch.title !== fields.title || batch.reason !== fields.reason ||
      batch.amountPerMemberSatang !== fields.amountPerMemberSatang ||
      batch.dueDate.getTime() !== fields.dueDate.getTime() ||
      (input.groupIds !== undefined && !idsMatch(batch.groupIds as Types.ObjectId[], input.groupIds))
    ) {
      throw new CohortServiceError("ข้อมูลไม่ตรงกับรายการชุดที่ต้องการทำต่อ", 409);
    }
    groupIds = (batch.groupIds as Types.ObjectId[]).map(String);
  } else {
    const preview = await makePreview(input, input.groupIds);
    if (preview.cohorts.some((cohort) => cohort.memberCount === 0)) {
      throw new CohortServiceError("ทุกรุ่นที่เลือกต้องมีสมาชิกที่เข้าเงื่อนไขอย่างน้อย 1 คน", 409);
    }
    groupIds = preview.cohorts.map((cohort) => cohort.groupId);
    batch = await CollectionBatchModel.create({
      ...fields,
      groupIds: groupIds.map((id) => new Types.ObjectId(id)),
      createdBy: new Types.ObjectId(actor.id),
    });
    batch = batch.toObject();
  }

  const batchId = String(batch._id);
  const collectionIds: string[] = [];
  const createdCollectionIds: string[] = [];
  const skippedCollectionIds: string[] = [];
  try {
    const batchActor = await persistedActor(batch.createdBy, actor);
    await writeAuditLog({
      operationId: stableAuditId(`batch:${batchId}:created`),
      actorUserId: batchActor.id,
      actorEmail: batchActor.email,
      groupId: null,
      category: "collection",
      action: "batch_created",
      entityType: "collection_batch",
      entityId: batch._id,
      metadata: { groupIds, title: fields.title, amountPerMemberSatang: fields.amountPerMemberSatang },
    });

    for (const groupId of groupIds) {
      let collection = await CollectionModel.findOne({ batchId: batch._id, groupId }).lean();
      if (!collection) {
        try {
          const created = await createCollectionWithPayments({
            groupId,
            type: "urgent",
            title: fields.title,
            reason: fields.reason,
            amountPerMemberSatang: fields.amountPerMemberSatang,
            dueDate: fields.dueDate,
            createdBy: actor.id,
            batchId: batch._id,
          });
          collection = await CollectionModel.findOne({ _id: created.collectionId, groupId, batchId: batch._id }).lean();
        } catch (err) {
          // The { batchId, groupId } unique index lost a race to a concurrent attempt:
          // that attempt owns this cohort's collection, so reuse it instead of failing.
          if (!isDuplicateKeyError(err)) throw err;
          collection = await CollectionModel.findOne({ batchId: batch._id, groupId }).lean();
          if (collection) {
            skippedCollectionIds.push(String(collection._id));
            collectionIds.push(String(collection._id));
            continue;
          }
        }
        if (!collection) {
          throw new CohortServiceError("สร้างรายการเก็บเงินแล้วแต่เชื่อมกับรายการชุดไม่สำเร็จ กรุณาตรวจสอบก่อนลองซ้ำ", 409);
        }
        createdCollectionIds.push(String(collection._id));
      } else {
        skippedCollectionIds.push(String(collection._id));
      }

      collectionIds.push(String(collection._id));
      const collectionActor = await persistedActor(collection.createdBy, actor);
      await writeAuditLog({
        operationId: stableAuditId(`batch:${batchId}:collection:${groupId}`),
        actorUserId: collectionActor.id,
        actorEmail: collectionActor.email,
        groupId,
        category: "collection",
        action: "batch_collection_created",
        entityType: "collection",
        entityId: collection._id,
        metadata: { batchId, groupId },
      });
    }
  } catch (error) {
    if (error instanceof BatchCreationError) throw error;
    throw new BatchCreationError(batchId, error);
  }

  return { batchId, collectionIds, createdCollectionIds, skippedCollectionIds };
}

export function isBatchLocked(collection: Pick<CollectionDoc, "batchId">): boolean {
  return collection.batchId != null;
}
