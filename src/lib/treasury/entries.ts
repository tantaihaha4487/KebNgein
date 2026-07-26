import mongoose, { type HydratedDocument } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import {
  TreasuryEntryModel,
  type TreasuryEntryDoc,
} from "@/lib/db/models";
import type { TreasuryEntryType } from "@/lib/constants";

export type ListTreasuryEntriesOptions = {
  entryType?: TreasuryEntryType;
  limit: number;
  skip: number;
};

export type CreateTreasuryEntryOptions = {
  entryType: TreasuryEntryType;
  title: string;
  amountSatang: number;
  occurredOn: Date;
  note?: string | null;
  receiptFileId?: mongoose.Types.ObjectId | null;
  receiptMimeType?: string | null;
  receiptFileSize?: number | null;
  createdBy: mongoose.Types.ObjectId | string;
};

export type TreasuryActor = { id: string };
export type TreasuryEntryRecord = TreasuryEntryDoc & { _id: mongoose.Types.ObjectId };

export async function listTreasuryEntries({
  entryType,
  limit,
  skip,
}: ListTreasuryEntriesOptions): Promise<TreasuryEntryRecord[]> {
  await dbConnect();
  const query = entryType ? { entryType } : {};
  return TreasuryEntryModel.find(query).sort({ occurredOn: -1 }).skip(skip).limit(limit).lean() as Promise<TreasuryEntryRecord[]>;
}

export async function createTreasuryEntry(
  input: CreateTreasuryEntryOptions
): Promise<HydratedDocument<TreasuryEntryDoc>> {
  await dbConnect();
  return TreasuryEntryModel.create(input) as unknown as HydratedDocument<TreasuryEntryDoc>;
}

export async function voidTreasuryEntry(
  entryId: string | mongoose.Types.ObjectId,
  actor: TreasuryActor,
  reason: string
): Promise<HydratedDocument<TreasuryEntryDoc> | null> {
  await dbConnect();
  return TreasuryEntryModel.findOneAndUpdate(
    { _id: entryId, status: "active" },
    {
      $set: {
        status: "voided",
        voidedBy: actor.id,
        voidedAt: new Date(),
        voidReason: reason,
      },
    },
    { returnDocument: "after" }
  );
}
