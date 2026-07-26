import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { classifySignInFailure } from "@/lib/auth/sign-in-failure";

describe("sign-in failure classification", () => {
  test("classifies a duplicate-key error on email as an account conflict", () => {
    const err = Object.assign(
      new Error(
        'E11000 duplicate key error collection: KebNgein.users index: email_1 dup key: { email: "a@ubu.ac.th" }'
      ),
      { code: 11000, keyPattern: { email: 1 }, keyValue: { email: "a@ubu.ac.th" } }
    );
    assert.equal(classifySignInFailure(err), "AccountEmailConflict");
  });

  test("classifies a duplicate-key error carrying only the message as an account conflict", () => {
    const err = new Error(
      "E11000 duplicate key error collection: KebNgein.users index: email_1 dup key: { : null }"
    );
    assert.equal(classifySignInFailure(err), "AccountEmailConflict");
  });

  test("classifies a duplicate-key error on googleId as a server error", () => {
    const err = Object.assign(new Error("E11000 duplicate key error"), {
      code: 11000,
      keyPattern: { googleId: 1 },
      keyValue: { googleId: "123" },
    });
    assert.equal(classifySignInFailure(err), "ServerError");
  });

  test("classifies an unreachable database as a server error", () => {
    const err = Object.assign(
      new Error("Server selection timed out after 8000 ms"),
      { name: "MongooseServerSelectionError" }
    );
    assert.equal(classifySignInFailure(err), "ServerError");
  });

  test("classifies a missing MONGODB_URI as a server error", () => {
    const err = new Error(
      "MONGODB_URI is not set. Add it to your .env file before starting the app."
    );
    assert.equal(classifySignInFailure(err), "ServerError");
  });

  test("classifies a non-Error throw as a server error", () => {
    assert.equal(classifySignInFailure("boom"), "ServerError");
    assert.equal(classifySignInFailure(null), "ServerError");
    assert.equal(classifySignInFailure(undefined), "ServerError");
  });
});
