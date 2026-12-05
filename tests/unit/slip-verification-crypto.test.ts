import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptSlipApiSecret,
  encryptSlipApiSecret,
  isSlipApiEncryptionKeyConfigured,
  maskSlipApiSecret,
  SlipApiEncryptionKeyError,
} from "@/lib/slip-verification/crypto";

const VALID_KEY = "0123456789abcdef0123456789abcdef";
const OTHER_KEY = "fedcba9876543210fedcba9876543210";

test("encrypts and decrypts secrets with random IV per call", () => {
  const secret = "slipok-secret-key-987654";
  const first = encryptSlipApiSecret(secret, VALID_KEY);
  const second = encryptSlipApiSecret(secret, VALID_KEY);

  assert.notEqual(first, second);
  assert.ok(first.startsWith("v1:"));
  assert.equal(decryptSlipApiSecret(first, VALID_KEY), secret);
  assert.equal(decryptSlipApiSecret(second, VALID_KEY), secret);
});

test("rejects missing or short SLIP_API_ENCRYPTION_KEY", () => {
  assert.equal(isSlipApiEncryptionKeyConfigured(""), false);
  assert.equal(isSlipApiEncryptionKeyConfigured("too-short"), false);
  assert.equal(isSlipApiEncryptionKeyConfigured(VALID_KEY), true);

  assert.throws(() => encryptSlipApiSecret("secret", ""), SlipApiEncryptionKeyError);
  assert.throws(() => encryptSlipApiSecret("secret", "short-key"), SlipApiEncryptionKeyError);
  assert.throws(() => decryptSlipApiSecret("v1:a:b:c", "short-key"), SlipApiEncryptionKeyError);
});

test("rejects tampered ciphertext or wrong decryption key", () => {
  const encrypted = encryptSlipApiSecret("my-api-token", VALID_KEY);
  assert.throws(() => decryptSlipApiSecret(encrypted, OTHER_KEY));

  const parts = encrypted.split(":");
  const tamperedTag = Buffer.from(parts[2], "base64");
  tamperedTag[0] ^= 0xff;
  parts[2] = tamperedTag.toString("base64");
  assert.throws(() => decryptSlipApiSecret(parts.join(":"), VALID_KEY));

  assert.throws(() => decryptSlipApiSecret("invalid-format", VALID_KEY));
});

test("masks secrets without revealing full value or prefix", () => {
  assert.equal(maskSlipApiSecret("sk_live_12345678abcd"), "••••abcd");
  assert.equal(maskSlipApiSecret("short"), "••••");
  assert.equal(maskSlipApiSecret("12345678"), "••••5678");
});
