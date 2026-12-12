import { createHmac, timingSafeEqual } from "node:crypto";

const QR_LINK_TTL_MS = 24 * 60 * 60 * 1000;

function sign(paymentId: string, expiresAt: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", `kebngein-payment-qr:${secret}`).update(`${paymentId}.${expiresAt}`).digest("hex");
}

/**
 * Signed, expiring path to one payment's QR image. LINE and Facebook hand downloads to the
 * phone's own browser, which has no KebNgein session, so the link itself is the authorization.
 * It names only the payment; the destination and amount always come from the database.
 */
export function createPaymentQrPath(paymentId: string, now = Date.now()): string {
  const expiresAt = String(now + QR_LINK_TTL_MS);
  return `/api/qr/${paymentId}?exp=${expiresAt}&sig=${sign(paymentId, expiresAt)}`;
}

export function isValidPaymentQrLink(paymentId: string, params: URLSearchParams, now = Date.now()): boolean {
  const expiresAt = params.get("exp") ?? "";
  if (!/^\d{1,15}$/.test(expiresAt) || Number(expiresAt) < now) return false;
  const provided = Buffer.from(params.get("sig") ?? "", "utf8");
  const expected = Buffer.from(sign(paymentId, expiresAt), "utf8");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
