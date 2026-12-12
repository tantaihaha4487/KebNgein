import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { countOwnOpenPayments } from "@/lib/billing/own-open-payments";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(() => clearCollections("collections", "payments"));

test("counts only the member's own unpaid or rejected payments in live collections", async () => {
  const userId = new mongoose.Types.ObjectId();
  const otherGroupId = new mongoose.Types.ObjectId();

  async function seed(status: string, options: { collectionStatus?: string; userId?: mongoose.Types.ObjectId; groupId?: unknown } = {}) {
    const groupId = options.groupId ?? TEST_GROUP_ID;
    const collection = await CollectionModel.collection.insertOne({
      groupId: new mongoose.Types.ObjectId(String(groupId)),
      status: options.collectionStatus ?? "active",
    });
    await PaymentModel.collection.insertOne({
      groupId: new mongoose.Types.ObjectId(String(groupId)),
      userId: options.userId ?? userId,
      studentRecordId: new mongoose.Types.ObjectId(),
      collectionId: collection.insertedId,
      status,
    });
  }

  await seed("unpaid");
  await seed("rejected");
  await seed("pending_review");
  await seed("paid");
  await seed("unpaid", { collectionStatus: "cancelled" });
  await seed("unpaid", { userId: new mongoose.Types.ObjectId() });
  await seed("unpaid", { groupId: otherGroupId });

  assert.equal(await countOwnOpenPayments({ userId: String(userId), groupId: String(TEST_GROUP_ID) }), 2);
});
