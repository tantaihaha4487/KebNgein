import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { enforceRateLimit, resetRateLimitersForTest } from "@/lib/http/rate-limit";

describe("enforceRateLimit", () => {
  afterEach(() => {
    resetRateLimitersForTest();
  });

  test("allows requests within quota and returns 429 with Retry-After once exceeded", async () => {
    resetRateLimitersForTest({ useMemory: true, pointsOverride: { slipUpload: 2 } });

    assert.equal(await enforceRateLimit("slipUpload", "user-1"), null);
    assert.equal(await enforceRateLimit("slipUpload", "user-1"), null);

    const blocked = await enforceRateLimit("slipUpload", "user-1");
    assert.ok(blocked);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("Retry-After")) >= 1);

    // Independent user key is unaffected
    assert.equal(await enforceRateLimit("slipUpload", "user-2"), null);
  });
});
