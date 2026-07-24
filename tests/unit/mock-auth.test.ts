import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { isMockAuthAllowed, looksLikeTestDatabase } from "@/lib/auth/mock-auth";

describe("mock auth guard", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.NODE_ENV;
    delete process.env.ALLOW_MOCK_AUTH;
    delete process.env.MONGODB_URI;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test("looksLikeTestDatabase requires 'test' in the db name", () => {
    assert.equal(looksLikeTestDatabase("mongodb://127.0.0.1:27017/KebNgein_test"), true);
    assert.equal(looksLikeTestDatabase("mongodb://127.0.0.1:27017/KebNgein"), false);
  });

  test("denied when NODE_ENV is production, even with the flag set", () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_MOCK_AUTH = "true";
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("denied when ALLOW_MOCK_AUTH flag is missing", () => {
    process.env.NODE_ENV = "test";
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("denied when the resolved Mongo URI doesn't look like a test database", () => {
    process.env.NODE_ENV = "test";
    process.env.ALLOW_MOCK_AUTH = "true";
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("allowed only when all three conditions hold", () => {
    process.env.NODE_ENV = "test";
    process.env.ALLOW_MOCK_AUTH = "true";
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), true);
  });
});
