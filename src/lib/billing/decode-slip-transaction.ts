import jsQR from "jsqr";
import sharp from "sharp";
import { isSlipBankCode, isSlipTransactionReference, type SlipTransaction } from "./slip-transaction";

function readFields(payload: string): Map<string, string> | null {
  const fields = new Map<string, string>();
  let offset = 0;
  while (offset < payload.length) {
    const tag = payload.slice(offset, offset + 2);
    const length = payload.slice(offset + 2, offset + 4);
    if (!/^[0-9]{2}$/.test(tag) || !/^[0-9]{2}$/.test(length) || fields.has(tag)) return null;
    const nextOffset = offset + 4 + Number(length);
    if (nextOffset > payload.length) return null;
    fields.set(tag, payload.slice(offset + 4, nextOffset));
    offset = nextOffset;
  }
  return fields;
}

function checksum(payload: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, "ascii")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
  }
  return crc.toString(16).padStart(4, "0").toUpperCase();
}

// Thai bank Slip Verify mini QR. The checksum validates the payload format.
export function parseSlipTransactionQr(payload: string): SlipTransaction | null {
  if (payload.length > 512 || !/^[ -~]+$/.test(payload)) return null;
  const fields = readFields(payload);
  const crc = fields?.get("91");
  if (!crc || !/^[0-9a-f]{4}$/i.test(crc) || !payload.endsWith(`9104${crc}`) ||
      checksum(payload.slice(0, -4)) !== crc.toUpperCase() || fields?.get("51") !== "TH") {
    return null;
  }
  const transaction = readFields(fields.get("00") ?? "");
  if (transaction?.get("00") !== "000001") return null;
  const bankCode = transaction.get("01");
  const referenceId = transaction.get("02");
  if (!bankCode || !referenceId || !isSlipBankCode(bankCode) || !isSlipTransactionReference(referenceId)) return null;
  return { bankCode, referenceId };
}

export async function decodeSlipTransaction(image: Buffer): Promise<SlipTransaction | null> {
  try {
    const { data, info } = await sharp(image, { limitInputPixels: 20_000_000 })
      .autoOrient()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const qr = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
    return qr ? parseSlipTransactionQr(qr.data) : null;
  } catch {
    return null;
  }
}
