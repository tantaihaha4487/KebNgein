import { Worker } from "node:worker_threads";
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

// jsQR is synchronous and scans the whole bitmap: about 1.2 s on a phone screenshot without
// a QR. Run it in a short-lived worker so one upload does not stall every other request.
// The worker source is a string so the bundler leaves it alone; jsqr is resolved at runtime
// from the app's own node_modules, where it is a direct dependency.
const QR_WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const jsQR = require(require.resolve("jsqr", { paths: [workerData.cwd] }));
const { pixels, width, height } = workerData;
const result = jsQR(new Uint8ClampedArray(pixels), width, height);
parentPort.postMessage(result ? result.data : null);
`;
const QR_WORKER_TIMEOUT_MS = 10_000;

class QrScanUnavailableError extends Error {}

// Resolves to the QR text, or null when the image has no QR. Rejects when the scan itself
// could not run (worker error or timeout), so callers can retry later instead of recording
// the slip as unreadable.
function scanQrInWorker(pixels: ArrayBuffer, width: number, height: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const worker = new Worker(QR_WORKER_SOURCE, {
      eval: true,
      workerData: { pixels, width, height, cwd: process.cwd() },
      transferList: [pixels],
    });
    const finish = (value: string | null | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new QrScanUnavailableError("QR scan timed out")), QR_WORKER_TIMEOUT_MS);
    worker.once("message", (value: unknown) => finish(typeof value === "string" ? value : null));
    worker.once("error", () => finish(new QrScanUnavailableError("QR worker failed")));
    worker.once("exit", () => finish(new QrScanUnavailableError("QR worker exited early")));
  });
}

/**
 * `null` means the image was read and has no valid bank slip QR. `undefined` means the scan
 * could not run this time; do not persist it, so a later read decodes the slip again.
 */
export async function decodeSlipTransaction(image: Buffer): Promise<SlipTransaction | null | undefined> {
  try {
    const { data, info } = await sharp(image, { limitInputPixels: 20_000_000 })
      .autoOrient()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Copy into a standalone ArrayBuffer so it can be transferred, not cloned.
    const pixels = new ArrayBuffer(data.byteLength);
    new Uint8Array(pixels).set(data);
    const payload = await scanQrInWorker(pixels, info.width, info.height);
    return payload ? parseSlipTransactionQr(payload) : null;
  } catch (error) {
    return error instanceof QrScanUnavailableError ? undefined : null;
  }
}
