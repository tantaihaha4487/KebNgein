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

type QrCandidate = {
  pixels: ArrayBuffer;
  width: number;
  height: number;
};

// jsQR is synchronous and scans the whole bitmap: about 1.2 s on a phone screenshot without
// a QR. Run it in a short-lived worker so one upload does not stall every other request.
// The worker source is a string so the bundler leaves it alone; jsqr is resolved at runtime
// from the app's own node_modules, where it is a direct dependency.
const QR_WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const jsQR = require(require.resolve("jsqr", { paths: [workerData.cwd] }));
const found = [];
for (const candidate of workerData.candidates) {
  const result = jsQR(new Uint8ClampedArray(candidate.pixels), candidate.width, candidate.height);
  if (result && result.data) found.push(result.data);
}
parentPort.postMessage(found);
`;
const QR_WORKER_TIMEOUT_MS = 10_000;
const SHARP_LIMIT_INPUT_PIXELS = 20_000_000;

class QrScanUnavailableError extends Error {}

function toTransferableCandidate(data: Buffer, width: number, height: number): QrCandidate {
  // Copy into a standalone ArrayBuffer so it can be transferred, not cloned.
  const pixels = new ArrayBuffer(data.byteLength);
  new Uint8Array(pixels).set(data);
  return { pixels, width, height };
}

// Resolves to decoded QR strings (or empty when none found). Rejects when the scan itself
// could not run (worker error or timeout), so callers can retry later instead of recording
// the slip as unreadable.
// Scan every crop; only the caller can tell whether decoded text is a valid slip.
export function scanQrCandidatesInWorker(candidates: QrCandidate[], timeoutMs: number): Promise<string[]> {
  if (candidates.length === 0) return Promise.resolve([]);
  if (timeoutMs <= 0) return Promise.reject(new QrScanUnavailableError("QR scan timed out"));

  return new Promise((resolve, reject) => {
    let settled = false;
    let worker: Worker;
    try {
      worker = new Worker(QR_WORKER_SOURCE, {
        eval: true,
        workerData: { candidates, cwd: process.cwd() },
        transferList: candidates.map((c) => c.pixels),
      });
    } catch {
      reject(new QrScanUnavailableError("QR worker failed to start"));
      return;
    }
    const finish = (value: string[] | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new QrScanUnavailableError("QR scan timed out")), timeoutMs);
    worker.once("message", (value: unknown) => {
      const payloads = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
      finish(payloads);
    });
    worker.once("error", () => finish(new QrScanUnavailableError("QR worker failed")));
    worker.once("exit", () => finish(new QrScanUnavailableError("QR worker exited early")));
  });
}

export type DecodedSlipQr = {
  transaction: SlipTransaction;
  rawPayload: string;
};

function findFirstValidSlipQr(payloads: string[]): DecodedSlipQr | null {
  for (const payload of payloads) {
    const parsed = parseSlipTransactionQr(payload);
    if (parsed) return { transaction: parsed, rawPayload: payload };
  }
  return null;
}

const BOTTOM_CROP_REGIONS = [
  { leftRatio: 0.5, topRatio: 0.62, widthRatio: 0.5, heightRatio: 0.38 },
  { leftRatio: 0.0, topRatio: 0.62, widthRatio: 0.5, heightRatio: 0.38 },
  { leftRatio: 0.2, topRatio: 0.62, widthRatio: 0.6, heightRatio: 0.38 },
  { leftRatio: 0.0, topRatio: 0.5, widthRatio: 1.0, heightRatio: 0.5 },
] as const;

async function buildCornerCropCandidates(image: Buffer): Promise<QrCandidate[]> {
  const meta = await sharp(image, { limitInputPixels: SHARP_LIMIT_INPUT_PIXELS }).metadata();
  const rawW = meta.width ?? 0;
  const rawH = meta.height ?? 0;
  const needsSwap = (meta.orientation ?? 1) >= 5;
  const w = needsSwap ? rawH : rawW;
  const h = needsSwap ? rawW : rawH;
  if (w < 200 || h < 200) return [];

  const candidates: QrCandidate[] = [];
  for (const region of BOTTOM_CROP_REGIONS) {
    const left = Math.max(0, Math.floor(w * region.leftRatio));
    const top = Math.max(0, Math.floor(h * region.topRatio));
    const width = Math.min(Math.ceil(w * region.widthRatio), w - left);
    const height = Math.min(Math.ceil(h * region.heightRatio), h - top);
    if (width < 32 || height < 32) continue;

    const { data, info } = await sharp(image, { limitInputPixels: SHARP_LIMIT_INPUT_PIXELS })
      .autoOrient()
      .extract({ left, top, width, height })
      .resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: false })
      .normalise()
      .toColourspace("srgb")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    candidates.push(toTransferableCandidate(data, info.width, info.height));
  }
  return candidates;
}

export type DecodeSlipTransactionDeps = {
  decodeFullImage: (image: Buffer) => Promise<QrCandidate>;
  buildCropCandidates: (image: Buffer) => Promise<QrCandidate[]>;
  scanCandidates: (candidates: QrCandidate[], timeoutMs: number) => Promise<string[]>;
};

async function decodeFullImageCandidate(image: Buffer): Promise<QrCandidate> {
  const { data, info } = await sharp(image, { limitInputPixels: SHARP_LIMIT_INPUT_PIXELS })
    .autoOrient()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return toTransferableCandidate(data, info.width, info.height);
}

/**
 * `null` means the image was read and has no valid bank slip QR. `undefined` means the scan
 * could not run this time; do not persist it, so a later read decodes the slip again.
 */
export async function decodeSlipQrWithDeps(
  image: Buffer,
  deps: Partial<DecodeSlipTransactionDeps> = {},
): Promise<DecodedSlipQr | null | undefined> {
  const decodeFullImage = deps.decodeFullImage ?? decodeFullImageCandidate;
  const buildCropCandidates = deps.buildCropCandidates ?? buildCornerCropCandidates;
  const scanCandidates = deps.scanCandidates ?? scanQrCandidatesInWorker;
  const deadline = Date.now() + QR_WORKER_TIMEOUT_MS;

  let fullCandidate: QrCandidate;
  try {
    fullCandidate = await decodeFullImage(image);
  } catch {
    return null;
  }

  try {
    const fullPayloads = await scanCandidates([fullCandidate], deadline - Date.now());
    const fullMatch = findFirstValidSlipQr(fullPayloads);
    if (fullMatch) return fullMatch;

    // Fallback for tall/HiDPI phone screenshots where the mini-QR in the bottom corners
    // becomes too small or noisy after full-image downscaling.
    const cropCandidates = await buildCropCandidates(image);
    if (cropCandidates.length === 0) return null;
    const cropPayloads = await scanCandidates(cropCandidates, deadline - Date.now());
    return findFirstValidSlipQr(cropPayloads);
  } catch {
    return undefined;
  }
}

export async function decodeSlipQr(image: Buffer): Promise<DecodedSlipQr | null | undefined> {
  return decodeSlipQrWithDeps(image);
}

export async function decodeSlipTransactionWithDeps(
  image: Buffer,
  deps: Partial<DecodeSlipTransactionDeps> = {},
): Promise<SlipTransaction | null | undefined> {
  const result = await decodeSlipQrWithDeps(image, deps);
  return result ? result.transaction : result;
}

export async function decodeSlipTransaction(image: Buffer): Promise<SlipTransaction | null | undefined> {
  return decodeSlipTransactionWithDeps(image);
}
