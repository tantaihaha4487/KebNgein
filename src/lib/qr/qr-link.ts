import { createHmac, timingSafeEqual } from "node:crypto";
import { PAYMENT_CHANNEL_KEYS, type PaymentChannelSettingsLike } from "@/lib/payment-destination/types";

const QR_LINK_TTL_MS = 24 * 60 * 60 * 1000;

function hmac(value: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", `kebngein-payment-qr:${secret}`).update(value).digest("hex");
}

/** Identifies the amount and destination a page shows. Keyed, so it never reveals the PromptPay number. */
export function paymentQrVersion(amountSatang: number, channels: PaymentChannelSettingsLike): string {
  return hmac(JSON.stringify([amountSatang, ...PAYMENT_CHANNEL_KEYS.map((key) => channels[key] ?? "")]));
}

/**
 * Signed, expiring path to one payment's QR image. LINE and Facebook hand downloads to the
 * phone's own browser, which has no KebNgein session, so the link itself is the authorization.
 * The version pins it to what the page showed: the route refuses once the bill says otherwise.
 */
export function createPaymentQrPath(paymentId: string, version: string, now = Date.now()): string {
  const expiresAt = String(now + QR_LINK_TTL_MS);
  return `/api/qr/${paymentId}?exp=${expiresAt}&v=${version}&sig=${hmac(`${paymentId}.${expiresAt}.${version}`)}`;
}

export function isValidPaymentQrLink(paymentId: string, params: URLSearchParams, now = Date.now()): boolean {
  const expiresAt = params.get("exp") ?? "";
  if (!/^\d{1,15}$/.test(expiresAt) || Number(expiresAt) < now) return false;
  const provided = Buffer.from(params.get("sig") ?? "", "utf8");
  const expected = Buffer.from(hmac(`${paymentId}.${expiresAt}.${params.get("v") ?? ""}`), "utf8");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
