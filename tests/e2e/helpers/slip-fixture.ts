import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { buildBotMiniQrPayload } from "@/lib/validation/bot-mini-qr";

/** Generates a valid PNG slip buffer containing a unique BOT Mini-QR payload for E2E uploads. */
export async function createBotMiniQrSlipBuffer(sendingBank = "004"): Promise<Buffer> {
  const uniqueRef = `E2E${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
  const payload = buildBotMiniQrPayload(sendingBank, uniqueRef);
  return QRCode.toBuffer(payload, { width: 240, margin: 2 });
}
