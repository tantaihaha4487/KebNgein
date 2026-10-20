import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { NotificationJobModel } from "@/lib/db/models";
import { retryNotificationJob } from "@/lib/notifications/retry-job";
import {
  clearCollections,
  connectTestDb,
  disconnectTestDb,
  TEST_GROUP_ID,
} from "../setup/test-db";

describe("retryNotificationJob", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("notificationjobs"));

  const now = new Date("2026-10-12T03:00:00.000Z");

  async function makeJob(overrides: Record<string, unknown> = {}) {
    return NotificationJobModel.create({
      groupId: TEST_GROUP_ID,
      type: "credit_available",
      recipientEmail: "member@ubu.ac.th",
      templateData: {},
      scheduledFor: new Date(now.getTime() - 60_000),
      ...overrides,
    });
  }

  test("atomically retries a failed job and clears prior attempt state", async () => {
    const job = await makeJob({
      status: "failed",
      attempts: 3,
      lastError: "provider failed",
    });

    const retried = await retryNotificationJob(String(job._id), now, String(TEST_GROUP_ID));

    assert.equal(retried?.status, "queued");
    assert.equal(retried?.attempts, 0);
    assert.equal(retried?.lastError, null);
    assert.equal(retried?.leaseExpiresAt, null);
    assert.equal(retried?.scheduledFor.getTime(), now.getTime());
  });

  test("does not reset a job after a processor has reclaimed its expired lease", async () => {
    const job = await makeJob({
      status: "processing",
      attempts: 1,
      leaseExpiresAt: new Date(now.getTime() - 1),
    });

    const reclaimed = await NotificationJobModel.findOneAndUpdate(
      {
        _id: job._id,
        status: "processing",
        leaseExpiresAt: { $lte: now },
      },
      {
        $set: { leaseExpiresAt: new Date(now.getTime() + 60_000) },
        $inc: { attempts: 1 },
      },
      { returnDocument: "after" }
    );
    assert.ok(reclaimed);

    const retried = await retryNotificationJob(String(job._id), now, String(TEST_GROUP_ID));
    const fresh = await NotificationJobModel.findById(job._id).lean();

    assert.equal(retried, null);
    assert.equal(fresh?.status, "processing");
    assert.equal(fresh?.attempts, 2);
    assert.equal(fresh?.leaseExpiresAt?.getTime(), now.getTime() + 60_000);
  });

  test("does not retry a processing job with a live lease", async () => {
    const job = await makeJob({
      status: "processing",
      leaseExpiresAt: new Date(now.getTime() + 60_000),
    });

    const retried = await retryNotificationJob(String(job._id), now, String(TEST_GROUP_ID));

    assert.equal(retried, null);
    assert.equal((await NotificationJobModel.findById(job._id).lean())?.status, "processing");
  });

  test("does not retry an unknown job id", async () => {
    const retried = await retryNotificationJob(String(new mongoose.Types.ObjectId()), now, String(TEST_GROUP_ID));
    assert.equal(retried, null);
  });
});
