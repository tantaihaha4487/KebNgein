import mongoose from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, TreasuryEntryModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";

export type TreasurySummary = {
  openingBalanceSatang: number;
  collectedSatang: number;
  manualIncomeSatang: number;
  totalIncomeSatang: number;
  totalExpenseSatang: number;
  centralBalanceSatang: number;
};

export async function getTreasurySummary(groupId: string): Promise<TreasurySummary> {
  await dbConnect();
  const objectId = new mongoose.Types.ObjectId(groupId);
  const [settings, collectedRows, entryRows] = await Promise.all([
    getCohortSettings(groupId),
    PaymentModel.aggregate<{ _id: null; total: number }>([
      { $match: { groupId: objectId, status: "paid" } },
      { $group: { _id: null, total: { $sum: "$paidAmountSatang" } } },
    ]),
    TreasuryEntryModel.aggregate<{ _id: string; total: number }>([
      { $match: { groupId: objectId, status: "active" } },
      { $group: { _id: "$entryType", total: { $sum: "$amountSatang" } } },
    ]),
  ]);

  const collectedSatang = collectedRows[0]?.total ?? 0;
  const manualIncomeSatang = entryRows.find((row) => row._id === "income")?.total ?? 0;
  const totalExpenseSatang = entryRows.find((row) => row._id === "expense")?.total ?? 0;
  const openingBalanceSatang = settings.treasuryOpeningBalanceSatang ?? 0;
  const totalIncomeSatang = openingBalanceSatang + collectedSatang + manualIncomeSatang;

  return {
    openingBalanceSatang,
    collectedSatang,
    manualIncomeSatang,
    totalIncomeSatang,
    totalExpenseSatang,
    centralBalanceSatang: totalIncomeSatang - totalExpenseSatang,
  };
}
