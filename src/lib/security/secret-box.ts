import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const CIPHER_PREFIX = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

const MIN_SECRET_LENGTH = 32;

function resolveMasterSecret(): string {
  const slipKey = process.env.SLIP_API_ENCRYPTION_KEY?.trim() ?? "";
  const authSecret = process.env.AUTH_SECRET?.trim() ?? "";
  const isProdRuntime =
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build";

  if (isProdRuntime) {
    if (slipKey.length < MIN_SECRET_LENGTH) {
      throw new Error(
        "SLIP_API_ENCRYPTION_KEY must be set (>= 32 chars) in production and kept separate from AUTH_SECRET."
      );
    }
    if (authSecret && slipKey === authSecret) {
      throw new Error("SLIP_API_ENCRYPTION_KEY must not match AUTH_SECRET in production.");
    }
    return slipKey;
  }

  const key = slipKey || authSecret;
  if (!key) {
    throw new Error(
      "SLIP_API_ENCRYPTION_KEY or AUTH_SECRET must be set to encrypt/decrypt slip API credentials."
    );
  }
  return key;
}

function deriveAesKey(): Buffer {
  const master = resolveMasterSecret();
  const derived = hkdfSync(
    "sha256",
    Buffer.from(master, "utf8"),
    Buffer.from("kebngein-slip-api-salt-v1", "utf8"),
    Buffer.from("kebngein-slip-api-aes-256-gcm", "utf8"),
    KEY_BYTES
  );
  return Buffer.from(derived);
}

/** Encrypts a credential string with AES-256-GCM before storing in MongoDB. */
export function encryptSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error("Cannot encrypt an empty secret");
  }
  const key = deriveAesKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/** Decrypts a credential string produced by `encryptSecret`. */
export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
    throw new Error("Unsupported encrypted secret format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const key = deriveAesKey();
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/** Returns only the trailing characters for safe UI status indicators (never full secret). */
export function maskSecretLast4(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return "";
  return trimmed.slice(-4);
}
