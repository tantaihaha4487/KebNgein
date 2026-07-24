import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { nextJobStatusAfterFailure } from "@/lib/notifications/process-queue";
import { NOTIFICATION_MAX_ATTEMPTS } from "@/lib/constants";

describe("nextJobStatusAfterFailure", () => {
  test("retries (stays queued) while under the max attempt count", () => {
    assert.equal(nextJobStatusAfterFailure(1, NOTIFICATION_MAX_ATTEMPTS), "queued");
    assert.equal(nextJobStatusAfterFailure(2, NOTIFICATION_MAX_ATTEMPTS), "queued");
  });

  test("becomes terminally failed once the max attempt count is reached", () => {
    assert.equal(nextJobStatusAfterFailure(NOTIFICATION_MAX_ATTEMPTS, NOTIFICATION_MAX_ATTEMPTS), "failed");
  });

  test("never exceeds terminal failed even if attempts somehow overshoot", () => {
    assert.equal(nextJobStatusAfterFailure(NOTIFICATION_MAX_ATTEMPTS + 1, NOTIFICATION_MAX_ATTEMPTS), "failed");
  });
});
