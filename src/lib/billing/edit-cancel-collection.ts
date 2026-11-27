import { createHash } from "node:crypto";
import mongoose, { type Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { paymentRevisionFilter } from "@/lib/db/payment-revision";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { MAX_AMOUNT_SATANG } from "@/lib/validation/amount";
import {
  acquireCollectionMutationLock,
  releaseCollectionMutationLock,
  renewCollectionMutationLock,
} from "@/lib/billing/collection-mutation-lock";

const REVERSAL_ELIGIBLE = ["unpaid", "rejected", "pending_review", "paid_by_credit"] as const;
const PAYMENT_STATUSES = ["unpaid", "rejected", "pending_review", "paid_by_credit", "paid"] as const;

export class CollectionOperationError extends Error {
  constructor(message: string, public readonly status: 400 | 403 | 404 | 409 = 409) {
    super(message);
    this.name = "CollectionOperationError";
  }
}

export type CollectionOperationActor = { userId: string; email: string };

export type EditCollectionInput = {
  collectionId: string;
  groupId: string;
  actor: CollectionOperationActor;
  title: string;
  reason: string | null;
  dueDate: Date;
  amountPerMemberSatang: number;
  previewHash: string;
};

type EditableCollectionFields = {
  title: string;
  reason: string | null;
  dueDate: Date;
  amountPerMemberSatang: number;
};

type CollectionEditJournal = {
  operationId: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  actorEmail: string;
  previewHash: string;
  before: EditableCollectionFields;
  after: EditableCollectionFields;
  affectedPaymentCount: number;
  affectedPaymentIds: Types.ObjectId[];
};

type CollectionCancellationJournal = {
  operationId: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  actorEmail: string;
  reason: string;
  previewHash: string;
  statusCounts: Record<string, number>;
  reversalEligiblePaymentCount: number;
  cashPaidPaymentCount: number;
  creditReturnedSatang: number;
  debtRestoredSatang: number;
};

export type CollectionEditPreview = { previewHash: string; affectedPaymentCount: number };

export type CancellationPreview = {
  previewHash: string;
  members: Array<{
    paymentId: string;
    name: string;
    studentId: string;
    status: string;
    creditToReturnSatang: number;
    debtToRestoreSatang: number;
  }>;
  totals: {
    reversalEligiblePaymentCount: number;
    creditToReturnSatang: number;
    debtToRestoreSatang: number;
    cashPaidPaymentCount: number;
  };
  statusCounts: Record<string, number>;
};

function requireValidEdit(input: Pick<EditableCollectionFields, "title" | "reason" | "amountPerMemberSatang" | "dueDate">) {
  const title = input.title.trim();
  const reason = input.reason?.trim() || null;
  if (!title || title.length > 200) throw new CollectionOperationError("กรุณาระบุชื่อรายการไม่เกิน 200 ตัวอักษร", 400);
  if ((reason?.length ?? 0) > 1000) throw new CollectionOperationError("เหตุผลต้องไม่เกิน 1,000 ตัวอักษร", 400);
  if (!Number.isSafeInteger(input.amountPerMemberSatang) || input.amountPerMemberSatang < 1 || input.amountPerMemberSatang > MAX_AMOUNT_SATANG) {
    throw new CollectionOperationError("จำนวนเงินไม่ถูกต้อง", 400);
  }
  if (!(input.dueDate instanceof Date) || Number.isNaN(input.dueDate.getTime())) {
    throw new CollectionOperationError("วันครบกำหนดไม่ถูกต้อง", 400);
  }
  return { title, reason };
}

function statusCountsOf(payments: Array<{ status: string }>): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(PAYMENT_STATUSES.map((status) => [status, 0]));
  for (const payment of payments) counts[payment.status] = (counts[payment.status] ?? 0) + 1;
  return counts;
}

/**
 * Cancellation preview hash includes every payment revision and financial/status field that
 * can change which members or amounts are reversed. It is re-created under the collection
 * mutation lock when the member confirms.
 */
export async function getCancellationPreview(input: {
  collectionId: string;
  groupId: string;
}): Promise<CancellationPreview> {
  await dbConnect();
  const collection = await CollectionModel.findOne(
    { _id: input.collectionId, groupId: input.groupId },
    { status: 1, memberSnapshot: 1 }
  ).lean();
  if (!collection) throw new CollectionOperationError("ไม่พบรายการเก็บเงิน", 404);
  if (collection.status !== "active") throw new CollectionOperationError("ยกเลิกได้เฉพาะรายการที่กำลังเก็บเงิน", 409);

  const payments = await PaymentModel.find({ collectionId: input.collectionId, groupId: input.groupId }).sort({ _id: 1 }).lean();
  const memberByUserId = new Map(collection.memberSnapshot.map((member) => [String(member.userId), member]));
  let creditToReturnSatang = 0;
  let debtToRestoreSatang = 0;
  const members: CancellationPreview["members"] = [];
  for (const payment of payments) {
    if (!(REVERSAL_ELIGIBLE as readonly string[]).includes(payment.status)) continue;
    const member = memberByUserId.get(String(payment.userId));
    const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(payment.balanceAppliedSatang ?? 0);
    creditToReturnSatang += creditAppliedSatang;
    debtToRestoreSatang += carriedDebtSatang;
    members.push({
      paymentId: String(payment._id),
      name: member?.name ?? "สมาชิก",
      studentId: member?.studentId ?? "-",
      status: payment.status,
      creditToReturnSatang: creditAppliedSatang,
      debtToRestoreSatang: carriedDebtSatang,
    });
  }
  if (!Number.isSafeInteger(creditToReturnSatang) || !Number.isSafeInteger(debtToRestoreSatang)) {
    throw new CollectionOperationError("ยอดรวมเกินขอบเขตที่ระบบรองรับ", 409);
  }

  const statusCounts = statusCountsOf(payments);
  const previewHash = createHash("sha256").update(JSON.stringify({
    collectionId: String(collection._id),
    payments: payments.map((payment) => ({
      id: String(payment._id),
      status: payment.status,
      revision: payment.mutationRevision ?? 0,
      original: payment.originalAmountSatang,
      balance: payment.balanceAppliedSatang ?? 0,
      net: payment.netAmountDueSatang,
      paid: payment.paidAmountSatang,
      slip: payment.activeSlipSubmissionId ? String(payment.activeSlipSubmissionId) : null,
    })),
  })).digest("hex");

  return {
    previewHash,
    members,
    totals: {
      reversalEligiblePaymentCount: members.length,
      creditToReturnSatang,
      debtToRestoreSatang,
      cashPaidPaymentCount: statusCounts.paid ?? 0,
    },
    statusCounts,
  };
}

function sameEditTarget(pending: CollectionEditJournal, target: EditableCollectionFields) {
  return pending.after.title === target.title &&
    (pending.after.reason ?? null) === target.reason &&
    new Date(pending.after.dueDate).getTime() === target.dueDate.getTime() &&
    pending.after.amountPerMemberSatang === target.amountPerMemberSatang;
}

async function makeEditPreview(collection: { _id: Types.ObjectId; amountPerMemberSatang: number }, groupId: string, target: EditableCollectionFields): Promise<CollectionEditPreview & { affectedPaymentIds: Types.ObjectId[] }> {
  const payments = await PaymentModel.find({ collectionId: collection._id, groupId }).sort({ _id: 1 })
    .select("_id status mutationRevision originalAmountSatang balanceAppliedSatang netAmountDueSatang balanceInitializationPending")
    .lean();
  if (payments.some((payment) => payment.status === "unpaid" && payment.balanceInitializationPending)) {
    throw new CollectionOperationError("กำลังตั้งยอดรายการของสมาชิก กรุณารอสักครู่แล้วลองใหม่", 409);
  }
  const affectedPaymentIds = target.amountPerMemberSatang === collection.amountPerMemberSatang
    ? []
    : payments.filter((payment) => payment.status === "unpaid" &&
        (payment.originalAmountSatang !== target.amountPerMemberSatang ||
          payment.netAmountDueSatang !== Math.max(0, target.amountPerMemberSatang - payment.balanceAppliedSatang)))
      .map((payment) => payment._id);
  const previewHash = createHash("sha256").update(JSON.stringify({
    collectionId: String(collection._id),
    target: {
      title: target.title,
      reason: target.reason,
      dueDate: target.dueDate.toISOString(),
      amountPerMemberSatang: target.amountPerMemberSatang,
    },
    payments: payments.map((payment) => ({
      id: String(payment._id), status: payment.status, revision: payment.mutationRevision ?? 0,
      original: payment.originalAmountSatang, balance: payment.balanceAppliedSatang ?? 0,
      net: payment.netAmountDueSatang, initializing: Boolean(payment.balanceInitializationPending),
    })),
  })).digest("hex");
  return { previewHash, affectedPaymentCount: affectedPaymentIds.length, affectedPaymentIds };
}

export async function getCollectionEditPreview(input: {
  collectionId: string; groupId: string; title: string; reason: string | null;
  dueDate: Date; amountPerMemberSatang: number;
}): Promise<CollectionEditPreview> {
  await dbConnect();
  const target = { ...requireValidEdit(input), dueDate: input.dueDate, amountPerMemberSatang: input.amountPerMemberSatang };
  const collection = await CollectionModel.findOne({ _id: input.collectionId, groupId: input.groupId }).lean();
  if (!collection) throw new CollectionOperationError("ไม่พบรายการเก็บเงิน", 404);
  if (collection.status !== "active") throw new CollectionOperationError("แก้ไขได้เฉพาะรายการที่กำลังเก็บเงิน", 409);
  if (collection.type === "urgent" && !target.reason) throw new CollectionOperationError("รายการเร่งด่วนต้องระบุเหตุผล", 400);
  const pending = collection.pendingEdit as unknown as CollectionEditJournal | null;
  if (pending && !sameEditTarget(pending, target)) {
    throw new CollectionOperationError("มีการแก้ไขที่ยังดำเนินการไม่เสร็จ กรุณาดำเนินการต่อด้วยข้อมูลเดิม", 409);
  }
  if (pending) {
    return { previewHash: pending.previewHash, affectedPaymentCount: pending.affectedPaymentCount };
  }
  const preview = await makeEditPreview(collection, input.groupId, target);
  return { previewHash: preview.previewHash, affectedPaymentCount: preview.affectedPaymentCount };
}

async function finishPendingEdit(collectionId: string, groupId: string, token: Types.ObjectId | string) {
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }, { pendingEdit: 1 }).lean();
  const pending = collection?.pendingEdit as unknown as CollectionEditJournal | null | undefined;
  if (!pending) return null;

  const amountChanged = pending.before.amountPerMemberSatang !== pending.after.amountPerMemberSatang;
  const payments = amountChanged
    ? await PaymentModel.find({ collectionId, groupId, status: "unpaid" }).sort({ _id: 1 }).lean()
    : [];
  for (const payment of payments) {
    if (!await renewCollectionMutationLock({ collectionId, groupId, token })) {
      throw new CollectionOperationError("การแก้ไขหมดเวลาปลอดภัย กรุณาลองบันทึกอีกครั้ง", 409);
    }
    if (payment.balanceInitializationPending) {
      throw new CollectionOperationError("กำลังตั้งยอดรายการของสมาชิก กรุณารอสักครู่แล้วลองใหม่", 409);
    }
    // Creation has already journaled the balance application. An edit changes the bill
    // snapshot only: keep that applied amount and clamp the payable amount at zero. In
    // particular, a zero-due payment stays `unpaid`; editing never spends/refunds balance
    // or silently changes it to `paid_by_credit`.
    const newNetAmountDueSatang = Math.max(0, pending.after.amountPerMemberSatang - payment.balanceAppliedSatang);
    if (payment.originalAmountSatang === pending.after.amountPerMemberSatang &&
        payment.netAmountDueSatang === newNetAmountDueSatang) continue;
    const updated = await PaymentModel.updateOne(
      {
        _id: payment._id,
        groupId,
        collectionId,
        status: "unpaid",
        balanceInitializationPending: { $ne: true },
        originalAmountSatang: payment.originalAmountSatang,
        balanceAppliedSatang: payment.balanceAppliedSatang,
        netAmountDueSatang: payment.netAmountDueSatang,
        ...paymentRevisionFilter(payment.mutationRevision ?? 0),
      },
      {
        $set: {
          originalAmountSatang: pending.after.amountPerMemberSatang,
          netAmountDueSatang: newNetAmountDueSatang,
        },
        $inc: { mutationRevision: 1 },
      }
    );
    if (updated.modifiedCount !== 1) {
      const latest = await PaymentModel.findById(payment._id).lean();
      if (latest?.status !== "unpaid" ||
          (latest.originalAmountSatang === pending.after.amountPerMemberSatang && latest.netAmountDueSatang === newNetAmountDueSatang)) continue;
      throw new CollectionOperationError("ข้อมูลการชำระเงินเปลี่ยนระหว่างแก้ไข กรุณารีเฟรชแล้วลองใหม่", 409);
    }
  }

  const finalized = await CollectionModel.findOneAndUpdate(
    { _id: collectionId, groupId, "mutationLock.token": token, "pendingEdit.operationId": pending.operationId },
    {
      $set: {
        title: pending.after.title,
        reason: pending.after.reason,
        dueDate: pending.after.dueDate,
        amountPerMemberSatang: pending.after.amountPerMemberSatang,
        pendingEdit: null,
        pendingEditAudit: pending,
      },
    },
    { returnDocument: "after" }
  ).lean();
  if (!finalized) throw new CollectionOperationError("บันทึกรายการไม่สำเร็จ กรุณารีเฟรชแล้วลองใหม่", 409);
  return pending;
}

async function writePendingEditAudit(collectionId: string, groupId: string) {
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }, { pendingEditAudit: 1 }).lean();
  const pending = collection?.pendingEditAudit as unknown as CollectionEditJournal | null | undefined;
  if (!pending) return;
  await writeAuditLog({
    operationId: pending.operationId,
    actorUserId: pending.actorUserId ? String(pending.actorUserId) : null,
    actorEmail: pending.actorEmail,
    groupId,
    category: "collection",
    action: "edited",
    entityType: "Collection",
    entityId: collectionId,
    metadata: {
      before: pending.before,
      after: pending.after,
      affectedPaymentCount: pending.affectedPaymentCount,
    },
  });
  await CollectionModel.updateOne(
    { _id: collectionId, groupId, "pendingEditAudit.operationId": pending.operationId },
    { $set: { pendingEditAudit: null } }
  );
}

async function getAffectedMembers(collectionId: string, groupId: string, pending: CollectionEditJournal) {
  const ids = (pending.affectedPaymentIds ?? []).map(String);
  if (ids.length === 0) return [];
  const [collection, payments] = await Promise.all([
    CollectionModel.findOne({ _id: collectionId, groupId }, { memberSnapshot: 1 }).lean(),
    PaymentModel.find({ _id: { $in: ids }, groupId, collectionId }, { userId: 1, originalAmountSatang: 1, netAmountDueSatang: 1 }).lean(),
  ]);
  const memberByUserId = new Map((collection?.memberSnapshot ?? []).map((member) => [String(member.userId), member]));
  return payments.map((payment) => {
    const member = memberByUserId.get(String(payment.userId));
    return {
      paymentId: String(payment._id),
      name: member?.name ?? "สมาชิก",
      studentId: member?.studentId ?? "-",
      originalAmountSatang: payment.originalAmountSatang,
      netAmountDueSatang: payment.netAmountDueSatang,
    };
  });
}

export async function editCollection(input: EditCollectionInput): Promise<{
  affectedPaymentCount: number;
  affectedMembers: Awaited<ReturnType<typeof getAffectedMembers>>;
}> {
  const target = { ...requireValidEdit(input), dueDate: input.dueDate, amountPerMemberSatang: input.amountPerMemberSatang };
  await dbConnect();
  const lock = await acquireCollectionMutationLock({ collectionId: input.collectionId, groupId: input.groupId, mode: "edit" });
  if (!lock.ok) throw new CollectionOperationError(lock.error, lock.status);
  try {
    await writePendingEditAudit(input.collectionId, input.groupId);
    let collection = await CollectionModel.findOne({ _id: input.collectionId, groupId: input.groupId }).lean();
    if (!collection) throw new CollectionOperationError("ไม่พบรายการเก็บเงิน", 404);
    if (collection.pendingCancellation) throw new CollectionOperationError("รายการนี้กำลังถูกยกเลิก", 409);
    if (collection.type === "urgent" && !target.reason) throw new CollectionOperationError("รายการเร่งด่วนต้องระบุเหตุผล", 400);

    let pending = collection.pendingEdit as unknown as CollectionEditJournal | null;
    if (pending) {
      if (!sameEditTarget(pending, target) || pending.previewHash !== input.previewHash) {
        throw new CollectionOperationError("มีการแก้ไขที่ยังดำเนินการไม่เสร็จ กรุณาลองบันทึกข้อมูลเดิมอีกครั้ง", 409);
      }
    } else {
      const before = {
        title: collection.title,
        reason: collection.reason ?? null,
        amountPerMemberSatang: collection.amountPerMemberSatang,
        dueDate: collection.dueDate,
      };
      const preview = await makeEditPreview(collection, input.groupId, target);
      if (preview.previewHash !== input.previewHash) {
        throw new CollectionOperationError("ข้อมูลสมาชิกหรือยอดเปลี่ยนหลังจากดูตัวอย่าง กรุณาดูตัวอย่างใหม่", 409);
      }
      const operation = {
        operationId: new mongoose.Types.ObjectId(),
        actorUserId: new mongoose.Types.ObjectId(input.actor.userId),
        actorEmail: input.actor.email,
        previewHash: preview.previewHash,
        before,
        after: target,
        affectedPaymentCount: preview.affectedPaymentCount,
        affectedPaymentIds: preview.affectedPaymentIds,
      };
      const recorded = await CollectionModel.findOneAndUpdate(
        { _id: input.collectionId, groupId: input.groupId, status: "active", "mutationLock.token": lock.token, pendingEdit: null, pendingCancellation: null },
        { $set: { pendingEdit: operation } },
        { returnDocument: "after" }
      ).lean();
      if (!recorded) throw new CollectionOperationError("สถานะรายการเพิ่งเปลี่ยน กรุณารีเฟรชหน้า", 409);
      collection = recorded;
      pending = operation;
    }

    await finishPendingEdit(input.collectionId, input.groupId, lock.token);
    await writePendingEditAudit(input.collectionId, input.groupId);
    await syncCollectionCompletion(input.collectionId, { userId: input.actor.userId, email: input.actor.email });
    const affectedMembers = await getAffectedMembers(input.collectionId, input.groupId, pending);
    return { affectedPaymentCount: pending.affectedPaymentCount, affectedMembers };
  } finally {
    await releaseCollectionMutationLock({ collectionId: input.collectionId, groupId: input.groupId, token: lock.token });
  }
}

function cancellationOperationFromPreview(input: {
  preview: CancellationPreview;
  previewHash: string;
  reason: string;
  actor: CollectionOperationActor;
}): CollectionCancellationJournal {
  return {
    operationId: new mongoose.Types.ObjectId(),
    actorUserId: new mongoose.Types.ObjectId(input.actor.userId),
    actorEmail: input.actor.email,
    reason: input.reason,
    previewHash: input.previewHash,
    statusCounts: input.preview.statusCounts,
    reversalEligiblePaymentCount: input.preview.totals.reversalEligiblePaymentCount,
    cashPaidPaymentCount: input.preview.totals.cashPaidPaymentCount,
    creditReturnedSatang: input.preview.totals.creditToReturnSatang,
    debtRestoredSatang: input.preview.totals.debtToRestoreSatang,
  };
}

async function processCancellationPayments(input: {
  collectionId: string;
  groupId: string;
  token: Types.ObjectId;
  collectionTitle: string;
  operation: CollectionCancellationJournal;
}) {
  const eligiblePayments = await PaymentModel.find({
    collectionId: input.collectionId,
    groupId: input.groupId,
    status: { $in: [...REVERSAL_ELIGIBLE] },
  }).sort({ _id: 1 }).lean();

  for (const payment of eligiblePayments) {
    if (!await renewCollectionMutationLock({ collectionId: input.collectionId, groupId: input.groupId, token: input.token })) {
      throw new CollectionOperationError("การคืนยอดหมดเวลาปลอดภัย กรุณาส่งคำขอยกเลิกซ้ำเพื่อดำเนินการต่อ", 409);
    }
    if (payment.cancellationReversedAt) continue;

    let current = payment;
    if (payment.cancellationReversalPending) {
      if (String(payment.cancellationReversalCollectionOperationId) !== String(input.operation.operationId)) {
        throw new CollectionOperationError("พบรายการคืนยอดที่รอตรวจสอบ กรุณาติดต่อ Super admin", 409);
      }
    } else {
      const reversalOperationId = new mongoose.Types.ObjectId();
      const claimed = await PaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          groupId: input.groupId,
          collectionId: input.collectionId,
          status: { $in: [...REVERSAL_ELIGIBLE] },
          cancellationReversalPending: { $ne: true },
          cancellationReversedAt: null,
          ...paymentRevisionFilter(payment.mutationRevision ?? 0),
        },
        {
          $set: {
            cancellationReversalOperationId: reversalOperationId,
            cancellationReversalCollectionOperationId: input.operation.operationId,
            cancellationReversalPending: true,
          },
          $inc: { mutationRevision: 1 },
        },
        { returnDocument: "after" }
      ).lean();
      if (!claimed) {
        current = await PaymentModel.findById(payment._id).lean() as typeof payment;
        if (current?.cancellationReversedAt) continue;
        if (!current?.cancellationReversalPending ||
            String(current.cancellationReversalCollectionOperationId) !== String(input.operation.operationId)) {
          throw new CollectionOperationError("ข้อมูลการชำระเงินเปลี่ยนระหว่างยกเลิก กรุณาลองใหม่", 409);
        }
      } else {
        current = claimed as typeof payment;
      }
    }

    const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(current.balanceAppliedSatang ?? 0);
    const amountDeltaSatang = creditAppliedSatang > 0 ? creditAppliedSatang : -carriedDebtSatang;
    if (amountDeltaSatang !== 0) {
      await writeLedgerEntry({
        userId: current.userId,
        studentRecordId: current.studentRecordId,
        sourceType: "collection_cancelled",
        amountDeltaSatang,
        collectionId: current.collectionId,
        paymentId: current._id,
        operationId: current.cancellationReversalOperationId!,
        actorUserId: input.operation.actorUserId,
        actorEmail: input.operation.actorEmail,
        reason: `ยกเลิกรายการ "${input.collectionTitle}" — ${input.operation.reason}`,
      });
    }

    await PaymentModel.updateOne(
      {
        _id: current._id,
        groupId: input.groupId,
        collectionId: input.collectionId,
        cancellationReversalOperationId: current.cancellationReversalOperationId,
        cancellationReversalCollectionOperationId: input.operation.operationId,
        cancellationReversalPending: true,
      },
      {
        $set: { cancellationReversalPending: false, cancellationReversedAt: new Date() },
        $inc: { mutationRevision: 1 },
      }
    );

    if (current.status === "pending_review" || current.status === "rejected") {
      await SlipSubmissionModel.updateMany(
        { paymentId: current._id, groupId: input.groupId, isActiveForDedup: true },
        { $set: { isActiveForDedup: false } }
      );
    }
  }
}

async function finalizeCancellationAudit(collectionId: string, groupId: string, operation: CollectionCancellationJournal) {
  await writeAuditLog({
    operationId: operation.operationId,
    actorUserId: operation.actorUserId ? String(operation.actorUserId) : null,
    actorEmail: operation.actorEmail,
    groupId,
    category: "collection",
    action: "cancelled",
    entityType: "Collection",
    entityId: collectionId,
    metadata: {
      reason: operation.reason,
      before: { status: "active" },
      after: { status: "cancelled" },
      countsByStatus: operation.statusCounts,
      reversalEligiblePaymentCount: operation.reversalEligiblePaymentCount,
      cashPaidPaymentCount: operation.cashPaidPaymentCount,
      creditReturnedSatang: operation.creditReturnedSatang,
      debtRestoredSatang: operation.debtRestoredSatang,
    },
  });
}

export async function cancelCollection(input: {
  collectionId: string;
  groupId: string;
  actor: CollectionOperationActor;
  reason: string;
  previewHash: string;
}): Promise<{ operationId: string; creditReturnedSatang: number; debtRestoredSatang: number }> {
  const reason = input.reason.trim();
  if (!reason || reason.length > 1000) throw new CollectionOperationError("กรุณาระบุเหตุผลการยกเลิกรายการไม่เกิน 1,000 ตัวอักษร", 400);
  if (!/^[a-f0-9]{64}$/i.test(input.previewHash)) throw new CollectionOperationError("ข้อมูลตัวอย่างการคืนยอดไม่ถูกต้อง กรุณาโหลดใหม่", 400);

  await dbConnect();
  const lock = await acquireCollectionMutationLock({ collectionId: input.collectionId, groupId: input.groupId, mode: "cancel" });
  if (!lock.ok) throw new CollectionOperationError(lock.error, lock.status);
  try {
    let collection = await CollectionModel.findOne({ _id: input.collectionId, groupId: input.groupId }).lean();
    if (!collection) throw new CollectionOperationError("ไม่พบรายการเก็บเงิน", 404);
    let operation = collection.pendingCancellation as unknown as CollectionCancellationJournal | null;
    if (collection.status === "active") {
      const preview = await getCancellationPreview({ collectionId: input.collectionId, groupId: input.groupId });
      if (preview.previewHash !== input.previewHash) {
        throw new CollectionOperationError("มีสมาชิกหรือยอดชำระเปลี่ยนหลังจากดูตัวอย่าง กรุณาโหลดตัวอย่างใหม่", 409);
      }
      operation = cancellationOperationFromPreview({ preview, previewHash: input.previewHash, reason, actor: input.actor });
      const cancelled = await CollectionModel.findOneAndUpdate(
        {
          _id: input.collectionId,
          groupId: input.groupId,
          status: "active",
          pendingCancellation: null,
          pendingEdit: null,
          "mutationLock.token": lock.token,
        },
        { $set: { status: "cancelled", pendingCancellation: operation } },
        { returnDocument: "after" }
      ).lean();
      if (!cancelled) throw new CollectionOperationError("สถานะรายการเพิ่งเปลี่ยน กรุณารีเฟรชหน้า", 409);
      collection = cancelled;
    } else {
      if (collection.status !== "cancelled" || !operation) {
        throw new CollectionOperationError("ยกเลิกได้เฉพาะรายการที่กำลังเก็บเงิน", 409);
      }
      if (operation.previewHash !== input.previewHash || operation.reason !== reason) {
        throw new CollectionOperationError("การยกเลิกนี้เริ่มดำเนินการแล้ว กรุณาส่งเหตุผลและตัวอย่างเดิมซ้ำเพื่อดำเนินการต่อ", 409);
      }
    }

    await processCancellationPayments({
      collectionId: input.collectionId,
      groupId: input.groupId,
      token: lock.token,
      collectionTitle: collection.title,
      operation,
    });
    await syncCollectionCompletion(input.collectionId, { userId: input.actor.userId, email: input.actor.email });
    await finalizeCancellationAudit(input.collectionId, input.groupId, operation);
    const finalized = await CollectionModel.updateOne(
      {
        _id: input.collectionId,
        groupId: input.groupId,
        status: "cancelled",
        "pendingCancellation.operationId": operation.operationId,
        "mutationLock.token": lock.token,
      },
      { $set: { cancellation: operation, pendingCancellation: null } }
    );
    if (finalized.modifiedCount !== 1) throw new CollectionOperationError("บันทึกผลการยกเลิกไม่สำเร็จ กรุณาส่งคำขอเดิมซ้ำ", 409);
    return {
      operationId: String(operation.operationId),
      creditReturnedSatang: operation.creditReturnedSatang,
      debtRestoredSatang: operation.debtRestoredSatang,
    };
  } finally {
    await releaseCollectionMutationLock({ collectionId: input.collectionId, groupId: input.groupId, token: lock.token });
  }
}

