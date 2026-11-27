import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, maskSecretLast4 } from "@/lib/security/secret-box";

describe("secret-box AES-256-GCM", () => {
  const originalKey = process.env.SLIP_API_ENCRYPTION_KEY;

  before(() => {
    process.env.SLIP_API_ENCRYPTION_KEY = "test-master-encryption-key-for-unit-tests-only-32chars";
  });

  after(() => {
    if (originalKey === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = originalKey;
  });

  test("encrypts and decrypts secret roundtrip", () => {
    const ciphertext = encryptSecret("sk_live_super_secret_9876");
    assert.ok(ciphertext.startsWith("v1:"));
    assert.ok(!ciphertext.includes("super_secret"));
    assert.equal(decryptSecret(ciphertext), "sk_live_super_secret_9876");
  });

  test("detects ciphertext tampering", () => {
    const ciphertext = encryptSecret("token-123456");
    const parts = ciphertext.split(":");
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:AAAA${parts[3].slice(4)}`;
    assert.throws(() => decryptSecret(tampered));
  });

  test("masks trailing 4 characters", () => {
    assert.equal(maskSecretLast4("abc1234567"), "4567");
    assert.equal(maskSecretLast4(""), "");
  });
});
