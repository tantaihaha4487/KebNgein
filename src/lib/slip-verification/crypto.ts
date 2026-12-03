import crypto from "node:crypto";

export const SLIP_API_ENCRYPTION_KEY_MIN_LENGTH = 32;
const ENCRYPTED_SECRET_PREFIX = "v1";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export class SlipApiEncryptionKeyError extends Error {
  constructor(message = "SLIP_API_ENCRYPTION_KEY is missing or shorter than 32 characters") {
    super(message);
    this.name = "SlipApiEncryptionKeyError";
  }
}

function resolveEncryptionKeyMaterial(rawKey?: string): string {
  const key = (rawKey ?? process.env.SLIP_API_ENCRYPTION_KEY ?? "").trim();
  if (key.length < SLIP_API_ENCRYPTION_KEY_MIN_LENGTH) {
    throw new SlipApiEncryptionKeyError();
  }
  return key;
}

function deriveAes256Key(keyMaterial: string): Buffer {
  return crypto.createHash("sha256").update(keyMaterial, "utf8").digest();
}

export function isSlipApiEncryptionKeyConfigured(rawKey?: string): boolean {
  const key = (rawKey ?? process.env.SLIP_API_ENCRYPTION_KEY ?? "").trim();
  return key.length >= SLIP_API_ENCRYPTION_KEY_MIN_LENGTH;
}

export function encryptSlipApiSecret(plaintext: string, rawKey?: string): string {
  const key = deriveAes256Key(resolveEncryptionKeyMaterial(rawKey));
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_SECRET_PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decryptSlipApiSecret(encoded: string, rawKey?: string): string {
  const key = deriveAes256Key(resolveEncryptionKeyMaterial(rawKey));
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== ENCRYPTED_SECRET_PREFIX) {
    throw new Error("Invalid encrypted slip API secret format");
  }
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");
  if (iv.length !== IV_BYTES || tag.length !== AUTH_TAG_BYTES) {
    throw new Error("Invalid encrypted slip API secret metadata");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function maskSlipApiSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length >= 8) {
    return `••••${trimmed.slice(-4)}`;
  }
  return "••••";
}
