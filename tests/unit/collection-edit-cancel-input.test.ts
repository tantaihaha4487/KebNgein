import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { validateCollectionEditInput } from "@/lib/billing/validate-collection-edit-input";
import { collectionMutationAccessStatus } from "@/lib/billing/collection-admin-access";
import mongoose from "mongoose";

describe("collection edit input validation", () => {
  test("converts a valid baht amount to integer satang and trims text", () => {
    const result = validateCollectionEditInput({
      title: "  ค่ากิจกรรม  ",
      reason: "  ปรับราคา  ",
      amountBaht: "12.34",
      dueDate: "2026-12-31",
    });
    assert.equal(result.valid, true);
    if (result.valid) {
      assert.deepEqual(result.value, {
        title: "ค่ากิจกรรม",
        reason: "ปรับราคา",
        amountPerMemberSatang: 1234,
        dueDate: new Date("2026-12-31"),
      });
    }
  });

  test("rejects missing title, invalid amount, and invalid date", () => {
    assert.equal(validateCollectionEditInput({ title: " ", amountBaht: 1, dueDate: "2026-12-31" }).valid, false);
    assert.equal(validateCollectionEditInput({ title: "A", amountBaht: "10.005", dueDate: "2026-12-31" }).valid, false);
    assert.equal(validateCollectionEditInput({ title: "A", amountBaht: 1, dueDate: "not-a-date" }).valid, false);
  });
});

describe("batch collection mutation access", () => {
  test("group admins receive 403 for batch collections while Super admins pass the route gate", () => {
    const batchCollection = { batchId: new mongoose.Types.ObjectId() };
    assert.equal(collectionMutationAccessStatus(batchCollection, false), 403);
    assert.equal(collectionMutationAccessStatus(batchCollection, true), 200);
    assert.equal(collectionMutationAccessStatus({ batchId: null }, false), 200);
  });
});
