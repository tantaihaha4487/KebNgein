import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { connectTestDb, disconnectTestDb, clearCollections, TEST_GROUP_ID } from "../setup/test-db";
import { detectDuplicateSlip } from "@/lib/validation/duplicate-slip";
import { SlipSubmissionModel } from "@/lib/db/models";
import mongoose from "mongoose";

describe("detectDuplicateSlip", () => {
  before(async () => {
    await connectTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearCollections("slipsubmissions");
  });

  function makeSlipSubmission(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      groupId: TEST_GROUP_ID,
      paymentId: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(),
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: "hash-a",
      mimeType: "image/png",
      fileSize: 1000,
      submittedPaidAmountSatang: 10000,
      ocrExtractedReferenceId: null,
      ...overrides,
    };
  }

  test("no matches: both flags false", async () => {
    const result = await detectDuplicateSlip(String(TEST_GROUP_ID), "hash-new", null);
    assert.deepEqual(result, { imageHash: false, referenceId: false });
  });

  test("matching file hash flags imageHash only", async () => {
    await SlipSubmissionModel.create(makeSlipSubmission({ fileHash: "hash-dup" }));
    const result = await detectDuplicateSlip(String(TEST_GROUP_ID), "hash-dup", null);
    assert.deepEqual(result, { imageHash: true, referenceId: false });
  });

  test("matching OCR reference id flags referenceId only", async () => {
    await SlipSubmissionModel.create(makeSlipSubmission({ fileHash: "hash-other", ocrExtractedReferenceId: "REF123" }));
    const result = await detectDuplicateSlip(String(TEST_GROUP_ID), "hash-new", "REF123");
    assert.deepEqual(result, { imageHash: false, referenceId: true });
  });

  test("both hash and reference match sets both flags", async () => {
    await SlipSubmissionModel.create(makeSlipSubmission({ fileHash: "hash-dup", ocrExtractedReferenceId: "REF123" }));
    const result = await detectDuplicateSlip(String(TEST_GROUP_ID), "hash-dup", "REF123");
    assert.deepEqual(result, { imageHash: true, referenceId: true });
  });

  test("excludeSlipSubmissionId excludes a submission from matching against itself", async () => {
    const slip = await SlipSubmissionModel.create(makeSlipSubmission({ fileHash: "hash-self" }));
    const result = await detectDuplicateSlip(String(TEST_GROUP_ID), "hash-self", null, String(slip._id));
    assert.deepEqual(result, { imageHash: false, referenceId: false });
  });
});
