import { CollectionModel, PaymentModel } from "@/lib/db/models";

/** The member's own unpaid or rejected payments; cancelled collections are frozen, not open. */
export async function countOwnOpenPayments({ userId, groupId }: { userId: string; groupId: string }): Promise<number> {
  const open = await PaymentModel.find(
    { userId, groupId, status: { $in: ["unpaid", "rejected"] } },
    { collectionId: 1 }
  ).lean();
  if (open.length === 0) return 0;
  const cancelled = await CollectionModel.find(
    { groupId, status: "cancelled", _id: { $in: open.map((payment) => payment.collectionId) } },
    { _id: 1 }
  ).lean();
  const cancelledIds = new Set(cancelled.map((collection) => String(collection._id)));
  return open.filter((payment) => !cancelledIds.has(String(payment.collectionId))).length;
}
