import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateUbuGoogleSignIn } from "@/lib/auth/validate-ubu-email";

describe("UBU Google sign-in backend validation", () => {
  test("accepts a verified @ubu.ac.th email", () => {
    const result = validateUbuGoogleSignIn({
      email: "student.name@ubu.ac.th",
      email_verified: true,
    });
    assert.equal(result.ok, true);
  });

  test("is case-insensitive on the domain", () => {
    const result = validateUbuGoogleSignIn({
      email: "Student.Name@UBU.AC.TH",
      email_verified: true,
    });
    assert.equal(result.ok, true);
  });

  test("rejects a non-UBU domain even if verified", () => {
    const result = validateUbuGoogleSignIn({
      email: "student@gmail.com",
      email_verified: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "wrong-domain");
  });

  test("rejects a similarly-named but wrong domain", () => {
    const result = validateUbuGoogleSignIn({
      email: "student@other.ac.th",
      email_verified: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "wrong-domain");
  });

  test("rejects a subdomain of ubu.ac.th — only the bare domain is accepted", () => {
    const result = validateUbuGoogleSignIn({
      email: "student@stu.ubu.ac.th",
      email_verified: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "wrong-domain");
  });

  test("rejects an unverified email even on the right domain", () => {
    const result = validateUbuGoogleSignIn({
      email: "student@ubu.ac.th",
      email_verified: false,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "not-verified");
  });

  test("rejects a missing email", () => {
    const result = validateUbuGoogleSignIn({ email_verified: true });
    assert.equal(result.ok, false);
  });
});
