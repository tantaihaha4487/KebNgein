import type { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { computeBalanceApplication } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { enqueueCollectionNotice } from "@/lib/notifications/enqueue";
import type { CollectionType } from "@/lib/constants";

export class NoEligibleMembersError extends Error {
  constructor() {
    super("ไม่มีสมาชิกที่เข้าเงื่อนไขสำหรับการเก็บเงินนี้");
    this.name = "NoEligibleMembersError";
  }
}

export type CreateCollectionInput = {
  type: CollectionType;
  title: string;
  reason: string | null;
  amountPerMemberSatang: number;
  dueDate: Date;
  createdBy: Types.ObjectId | string | null;
  billingCycleId?: Types.ObjectId | string | null;
  cycleRunKey?: string | null;
};

export type CreateCollectionResult = {
  collectionId: string;
  memberCount: number;
  paidByCreditCount: number;
  notificationsQueued: number;
  totalOriginalAmountSatang: number;
};

/**
 * Shared creation flow for both urgent (§14.3) and recurring/cron-generated
 * (§13.3) collections: snapshot eligible members, apply each member's
 * existing balance, create Collection + Payment records, auto-cover
 * fully-credited payments, and enqueue notices for the rest. Payments are
 * created one member at a time (no multi-document transactions available —
 * see AGENTS.md) rather than batched, so a mid-loop failure leaves earlier
 * payments intact instead of silently missing.
 */
export async function createCollectionWithPayments(input: CreateCollectionInput): Promise<CreateCollectionResult> {
  await dbConnect();

  const members = await getEligibleMembers();
  if (members.length === 0) throw new NoEligibleMembersError();

  const collection = await CollectionModel.create({
    type: input.type,
    billingCycleId: input.billingCycleId ?? null,
    ...(input.cycleRunKey ? { cycleRunKey: input.cycleRunKey } : {}),
    title: input.title,
    reason: input.reason,
    amountPerMemberSatang: input.amountPerMemberSatang,
    dueDate: input.dueDate,
    status: "active",
    createdBy: input.createdBy,
    memberSnapshot: members.map((m) => ({
      userId: m.userId,
      studentRecordId: m.studentRecordId,
      studentId: m.studentId,
      name: m.name,
    })),
  });

  const appUrl = process.env.APP_URL ?? "";
  let paidByCreditCount = 0;
  let notificationsQueued = 0;
  let totalOriginalAmountSatang = 0;

  for (const member of members) {
    totalOriginalAmountSatang += input.amountPerMemberSatang;
    const application = computeBalanceApplication(input.amountPerMemberSatang, member.balanceSatang);
    const status = application.netAmountDueSatang <= 0 ? "paid_by_credit" : "unpaid";

    const payment = await PaymentModel.create({
      collectionId: collection._id,
      userId: member.userId,
      studentRecordId: member.studentRecordId,
      originalAmountSatang: application.originalAmountSatang,
      balanceAppliedSatang: application.balanceAppliedSatang,
      netAmountDueSatang: application.netAmountDueSatang,
      status,
    });

    if (application.balanceAppliedSatang !== 0) {
      await writeLedgerEntry({
        userId: member.userId,
        studentRecordId: member.studentRecordId,
        sourceType: "credit_applied",
        amountDeltaSatang: -application.balanceAppliedSatang,
        collectionId: collection._id,
        paymentId: payment._id,
        reason: `นำยอดคงเหลือมาใช้กับรายการ "${input.title}"`,
      });
    }

    if (status === "paid_by_credit") {
      paidByCreditCount++;
    } else {
      await enqueueCollectionNotice({
        paymentId: payment._id,
        collectionId: collection._id,
        recipientUserId: member.userId,
        recipientEmail: member.email,
        templateData: {
          memberName: member.name,
          collectionTitle: input.title,
          reason: input.reason ?? "",
          dueDate: input.dueDate.toISOString(),
          originalAmountSatang: application.originalAmountSatang,
          balanceAppliedSatang: application.balanceAppliedSatang,
          netAmountDueSatang: application.netAmountDueSatang,
          studentId: member.studentId,
          paymentUrl: `${appUrl}/payments/${payment._id}`,
        },
      });
      notificationsQueued++;
    }
  }

  collection.notificationSummary = { queued: notificationsQueued, sent: 0, failed: 0 };
  await collection.save();

  // Everyone's existing credit covered the whole bill — the collection is already done.
  if (paidByCreditCount === members.length) {
    await syncCollectionCompletion(collection._id);
  }

  return {
    collectionId: String(collection._id),
    memberCount: members.length,
    paidByCreditCount,
    notificationsQueued,
    totalOriginalAmountSatang,
  };
}
