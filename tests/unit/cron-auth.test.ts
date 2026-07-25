import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";

const VALID_SECRET = "s3cr3t-with-enough-entropy-to-pass";

function requestWith(authorization?: string): Request {
  return new Request("https://example.com/api/cron/run-due-cycles", {
    headers: authorization ? { authorization } : {},
  });
}

describe("isAuthorizedCronRequest", () => {
  const original = process.env.CRON_SECRET;
  beforeEach(() => {
    delete process.env.CRON_SECRET;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  /*
    The regression this whole module exists for. The previous check interpolated the env var into
    the comparison target, so an unset CRON_SECRET made the expected header the literal string
    "Bearer undefined" — a value any anonymous caller can send, on routes that generate billing
    and drain the email queue.
  */
  test("rejects 'Bearer undefined' when CRON_SECRET is unset", () => {
    assert.equal(isAuthorizedCronRequest(requestWith("Bearer undefined")), false);
  });

  test("rejects an empty CRON_SECRET, which would otherwise expect 'Bearer '", () => {
    process.env.CRON_SECRET = "";
    assert.equal(isAuthorizedCronRequest(requestWith("Bearer ")), false);
    assert.equal(isAuthorizedCronRequest(requestWith("Bearer undefined")), false);
  });

  test("rejects a secret shorter than the minimum even when the header matches it exactly", () => {
    process.env.CRON_SECRET = "short";
    assert.equal(isAuthorizedCronRequest(requestWith("Bearer short")), false);
  });

  test("accepts the correct secret", () => {
    process.env.CRON_SECRET = VALID_SECRET;
    assert.equal(isAuthorizedCronRequest(requestWith(`Bearer ${VALID_SECRET}`)), true);
  });

  test("rejects a wrong secret of the same length", () => {
    process.env.CRON_SECRET = VALID_SECRET;
    const sameLengthWrong = "x".repeat(VALID_SECRET.length);
    assert.equal(isAuthorizedCronRequest(requestWith(`Bearer ${sameLengthWrong}`)), false);
  });

  test("rejects a missing header, a bare secret, and the wrong scheme", () => {
    process.env.CRON_SECRET = VALID_SECRET;
    assert.equal(isAuthorizedCronRequest(requestWith()), false);
    assert.equal(isAuthorizedCronRequest(requestWith(VALID_SECRET)), false);
    assert.equal(isAuthorizedCronRequest(requestWith(`Basic ${VALID_SECRET}`)), false);
  });

  // timingSafeEqual throws on unequal-length buffers, so a length mismatch must be caught before
  // it is reached — a prefix of the real secret is the case that would crash the route.
  test("rejects a prefix of the real secret without throwing", () => {
    process.env.CRON_SECRET = VALID_SECRET;
    assert.equal(isAuthorizedCronRequest(requestWith(`Bearer ${VALID_SECRET.slice(0, 8)}`)), false);
  });
});
