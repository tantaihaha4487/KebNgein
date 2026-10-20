import type { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { enqueueCreditAvailableNotice } from "@/lib/notifications/enqueue";

/**
 * Requirement §18.6: after credit lands on a member's balance (approved overpayment or an
 * admin adjustment), tell them it can be spent on whatever is still outstanding.
 *
 * Called only from the credit-increasing paths, and silently does nothing when there's no
 * usable credit or nothing open — so callers don't have to pre-check. Ordinary callers
 * use best-effort enqueue. Durable callers pass an operationId, propagate failures and
 * retain their own recovery journal without rolling back the committed balance.
 */
export async function notifyCreditAvailable(userId: Types.ObjectId | string, options: { operationId?: Types.ObjectId | string } = {}): Promise<void> {
  try {
    await dbConnect();

    const user = await UserModel.findById(userId, { email: 1, name: 1, balanceSatang: 1, status: 1, groupId: 1 }).lean();
    if (!user || user.status !== "active" || user.balanceSatang <= 0 || !user.groupId) return;

    const availableCollectionIds = await CollectionModel.find(
      { groupId: user.groupId, status: { $ne: "cancelled" } },
      { _id: 1 }
    ).lean();
    if (availableCollectionIds.length === 0) return;
    const openPayments = await PaymentModel.find(
      { groupId: user.groupId, userId, collectionId: { $in: availableCollectionIds.map((collection) => collection._id) }, status: { $in: ["unpaid", "rejected"] }, netAmountDueSatang: { $gt: 0 } },
      { collectionId: 1, netAmountDueSatang: 1 }
    )
      .sort({ createdAt: 1 })
      .lean();
    if (openPayments.length === 0) return;

    const collections = await CollectionModel.find(
      { _id: { $in: openPayments.map((p) => p.collectionId) }, groupId: user.groupId },
      { title: 1 }
    ).lean();
    const titleById = new Map(collections.map((c) => [String(c._id), c.title]));

    const appUrl = process.env.APP_URL ?? "";
    await enqueueCreditAvailableNotice({
      groupId: user.groupId,
      operationId: options.operationId,
      recipientUserId: user._id,
      recipientEmail: user.email,
      templateData: {
        memberName: user.name ?? "",
        balanceSatang: user.balanceSatang,
        openPayments: openPayments.map((p) => ({
          collectionTitle: titleById.get(String(p.collectionId)) ?? "",
          netAmountDueSatang: p.netAmountDueSatang,
        })),
        // Deep-links to the oldest open payment — the one they most likely owe first.
        paymentUrl: `${appUrl}/payments/${openPayments[0]._id}`,
      },
    });
  } catch (error) {
    // Durable callers retain their journal and retry; existing callers remain best-effort.
    if (options.operationId) throw error;
    // Best-effort: the balance change is already committed and must stand on its own.
  }
}
