import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { isMockAuthAllowed, looksLikeTestDatabase } from "@/lib/auth/mock-auth";

describe("mock auth guard", () => {
  const originalEnv = { ...process.env };
  const mutableEnv = process.env as Record<string, string | undefined>;

  beforeEach(() => {
    delete mutableEnv.NODE_ENV;
    delete mutableEnv.ALLOW_MOCK_AUTH;
    delete mutableEnv.MONGODB_URI;
  });

  afterEach(() => {
    for (const key of ["NODE_ENV", "ALLOW_MOCK_AUTH", "MONGODB_URI"]) {
      const value = originalEnv[key];
      if (value === undefined) delete mutableEnv[key];
      else mutableEnv[key] = value;
    }
  });

  test("looksLikeTestDatabase requires 'test' in the db name", () => {
    assert.equal(looksLikeTestDatabase("mongodb://127.0.0.1:27017/KebNgein_test"), true);
    assert.equal(looksLikeTestDatabase("mongodb://127.0.0.1:27017/KebNgein"), false);
  });

  test("denied when NODE_ENV is production, even with the flag set", () => {
    mutableEnv.NODE_ENV = "production";
    mutableEnv.ALLOW_MOCK_AUTH = "true";
    mutableEnv.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("denied when ALLOW_MOCK_AUTH flag is missing", () => {
    mutableEnv.NODE_ENV = "test";
    mutableEnv.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("denied when the resolved Mongo URI doesn't look like a test database", () => {
    mutableEnv.NODE_ENV = "test";
    mutableEnv.ALLOW_MOCK_AUTH = "true";
    mutableEnv.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein";
    assert.equal(isMockAuthAllowed(), false);
  });

  test("allowed only when all three conditions hold", () => {
    mutableEnv.NODE_ENV = "test";
    mutableEnv.ALLOW_MOCK_AUTH = "true";
    mutableEnv.MONGODB_URI = "mongodb://127.0.0.1:27017/KebNgein_test";
    assert.equal(isMockAuthAllowed(), true);
  });
});
