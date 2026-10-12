import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { redactMongoUri } from "@/lib/db/mongo-uri";

describe("redactMongoUri", () => {
  test("removes credentials and query options while preserving the target", () => {
    const safeUri = redactMongoUri(
      "mongodb://student:very-secret@db.example.test:27017/kebngein?authSource=admin&sslKeyPassword=also-secret#fragment"
    );

    assert.equal(safeUri, "mongodb://db.example.test:27017/kebngein");
    assert.doesNotMatch(safeUri, /student|very-secret|also-secret|authSource|fragment/);
  });

  test("does not echo an invalid URI", () => {
    assert.equal(redactMongoUri("not a connection string with a password"), "[invalid MongoDB URI]");
  });
});
