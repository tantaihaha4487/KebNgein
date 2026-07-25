import generatePayload from "promptpay-qr";
import QRCode from "qrcode";
import { satangToBaht } from "@/lib/validation/amount";

/** Requirement §16.3: EMV QR payload for the global PromptPay ID, optionally pinned to a net amount due. */
export function generatePromptPayPayload(promptPayId: string, amountSatang?: number): string {
  const options = amountSatang != null ? { amount: satangToBaht(amountSatang) } : {};
  return generatePayload(promptPayId, options);
}

/** Data URL — for inline <img src> on the payment page. */
export async function generatePromptPayQrDataUrl(promptPayId: string, amountSatang?: number): Promise<string> {
  const payload = generatePromptPayPayload(promptPayId, amountSatang);
  return QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 1, width: 320 });
}

/** PNG buffer — for the inline `cid:` email attachment (mail clients strip `data:` URI images). */
export async function generatePromptPayQrBuffer(promptPayId: string, amountSatang?: number): Promise<Buffer> {
  const payload = generatePromptPayPayload(promptPayId, amountSatang);
  return QRCode.toBuffer(payload, { errorCorrectionLevel: "M", margin: 1, width: 320 });
}
