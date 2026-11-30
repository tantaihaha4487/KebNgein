import assert from "node:assert/strict";
import { test } from "node:test";
import QRCode from "qrcode";
import sharp from "sharp";
import {
  decodeSlipTransaction,
  decodeSlipTransactionWithDeps,
  parseSlipTransactionQr,
  scanQrCandidatesInWorker,
} from "@/lib/billing/decode-slip-transaction";
import { compareSlipOcr, slipTransactionKey } from "@/lib/billing/slip-transaction";
import { parseSlipOcrText } from "@/lib/ocr/parse-slip-text";
import { makeSlipQrImage, makeSlipQrPayload } from "../setup/slip-qr-fixture";

const transaction = { bankCode: "004", referenceId: "000A1bC45aBC6789" };

test("reads a Thai bank mini QR, preserving case and leading zeroes", () => {
  const payload = makeSlipQrPayload(transaction.bankCode, transaction.referenceId);
  assert.deepEqual(parseSlipTransactionQr(payload), transaction);
  assert.equal(slipTransactionKey(transaction), "004:000A1bC45aBC6789");
  assert.equal(parseSlipTransactionQr(payload.replace("004", "014")), null);
  assert.equal(parseSlipTransactionQr(payload + "0000"), null);
  assert.equal(parseSlipTransactionQr(makeSlipQrPayload("ABC", transaction.referenceId)), null);
  assert.equal(parseSlipTransactionQr("00020101021229370016A000000677010111"), null);
  assert.equal(parseSlipTransactionQr("https://example.com"), null);
});

test("decodes the same reference after resizing and rotating to another format", async () => {
  const png = await makeSlipQrImage(transaction.bankCode, transaction.referenceId);
  const jpeg = await sharp(png).resize(260).jpeg({ quality: 55 }).toBuffer();
  const webp = await sharp(png).rotate(90).webp().toBuffer();
  for (const image of [png, jpeg, webp]) {
    assert.deepEqual(await decodeSlipTransaction(image), transaction);
  }
  assert.equal(await decodeSlipTransaction(Buffer.from("invalid image")), null);
});

test("compares QR with the OCR references from Thai and English slip labels", () => {
  for (const text of [`เลขที่รายการ: ${transaction.referenceId}`, `Transaction ID:\n${transaction.referenceId}`]) {
    assert.equal(compareSlipOcr(transaction, parseSlipOcrText(text).referenceId), "match");
  }
  assert.equal(compareSlipOcr(transaction, transaction.referenceId.toUpperCase()), "mismatch");
  assert.equal(compareSlipOcr(transaction, null), "unavailable");
});

async function makePhoneSlipFixture(opts: {
  width: number;
  height: number;
  qrSize: number;
  corner: "br" | "bl" | "bc";
  jpegQuality: number;
  includeQr?: boolean;
  promoQrOverlay?: Buffer;
}): Promise<Buffer> {
  const pad = Math.round(opts.width * 0.05);
  const svgLines = Array.from({ length: 18 }, (_, i) =>
    `<rect x="${pad}" y="${120 + i * 90}" width="${Math.round(opts.width * (0.4 + (i % 4) * 0.14))}" height="24" rx="6" fill="${i % 2 ? "#cbd5e1" : "#94a3b8"}" />`
  ).join("");
  const bgSvg = Buffer.from(
    `<svg width="${opts.width}" height="${opts.height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f8fafc"/>
      <rect x="0" y="0" width="100%" height="100" fill="#0f766e"/>
      ${svgLines}
    </svg>`
  );

  const composites: sharp.OverlayOptions[] = [];
  if (opts.includeQr !== false) {
    const baseQr = await makeSlipQrImage(transaction.bankCode, transaction.referenceId);
    const qrResized = await sharp(baseQr).resize(opts.qrSize, opts.qrSize).png().toBuffer();
    const left =
      opts.corner === "br"
        ? opts.width - opts.qrSize - pad
        : opts.corner === "bl"
          ? pad
          : Math.round((opts.width - opts.qrSize) / 2);
    const top = opts.height - opts.qrSize - Math.round(opts.height * 0.08);
    composites.push({ input: qrResized, left, top });
  }
  if (opts.promoQrOverlay) {
    composites.push({ input: opts.promoQrOverlay, left: pad, top: 140 });
  }

  return sharp(bgSvg).composite(composites).jpeg({ quality: opts.jpegQuality }).toBuffer();
}

test("corner-crop decodes mini-QR from tall and HiDPI phone slips across bottom positions", async () => {
  const cases = [
    { width: 1080, height: 2400, qrSize: 160, corner: "br" as const, jpegQuality: 55 },
    { width: 1440, height: 3200, qrSize: 180, corner: "br" as const, jpegQuality: 55 },
    { width: 1440, height: 3200, qrSize: 140, corner: "bl" as const, jpegQuality: 50 },
    { width: 1170, height: 2532, qrSize: 125, corner: "bc" as const, jpegQuality: 45 },
    { width: 1080, height: 3600, qrSize: 160, corner: "br" as const, jpegQuality: 60 },
  ];

  for (const spec of cases) {
    const slip = await makePhoneSlipFixture(spec);
    assert.deepEqual(
      await decodeSlipTransaction(slip),
      transaction,
      `Expected corner-crop to decode ${spec.width}x${spec.height} (${spec.corner}, ${spec.qrSize}px)`
    );
  }
});

test("ignores promotional URL QR codes elsewhere on the slip and finds the bank mini-QR", async () => {
  const promoQr = await QRCode.toBuffer("https://example.com/promo", { width: 320, margin: 2 });
  const slip = await makePhoneSlipFixture({
    width: 1080,
    height: 2400,
    qrSize: 150,
    corner: "br",
    jpegQuality: 55,
    promoQrOverlay: promoQr,
  });

  assert.deepEqual(await decodeSlipTransaction(slip), transaction);
});

test("the crop worker returns decoded QR text from every candidate", async () => {
  const payload = makeSlipQrPayload(transaction.bankCode, transaction.referenceId);
  const other = "https://example.com/receipt-info";
  const makeCandidate = async (text: string) => {
    const png = await QRCode.toBuffer(text, { width: 220, margin: 3 });
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { pixels: Uint8Array.from(data).buffer, width: info.width, height: info.height };
  };
  const candidates = await Promise.all([makeCandidate(payload), makeCandidate(other)]);
  assert.deepEqual(await scanQrCandidatesInWorker(candidates, 10_000), [payload, other]);
});

test("uses a later crop when the first decoded QR is rejected by validation", async () => {
  const payload = makeSlipQrPayload(transaction.bankCode, transaction.referenceId);
  const rejected = "not-a-slip";
  assert.equal(parseSlipTransactionQr(rejected), null);
  const candidate = () => ({ pixels: new ArrayBuffer(4), width: 1, height: 1 });
  let scans = 0;
  const result = await decodeSlipTransactionWithDeps(Buffer.alloc(0), {
    decodeFullImage: async () => candidate(),
    buildCropCandidates: async () => [candidate(), candidate()],
    scanCandidates: async () => (++scans === 1 ? [] : [rejected, payload]),
  });
  assert.equal(scans, 2);
  assert.deepEqual(result, transaction);
});

test("handles EXIF-rotated portrait slips and returns null when no QR exists", async () => {
  const uprightSlip = await makePhoneSlipFixture({
    width: 1080,
    height: 2400,
    qrSize: 160,
    corner: "br",
    jpegQuality: 65,
  });
  // Store pixels rotated 270deg with EXIF orientation 6 so visual orientation after autoOrient is portrait.
  const exifRotatedSlip = await sharp(uprightSlip)
    .rotate(270)
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 70 })
    .toBuffer();

  assert.deepEqual(await decodeSlipTransaction(exifRotatedSlip), transaction);

  const noQrSlip = await makePhoneSlipFixture({
    width: 1080,
    height: 2400,
    qrSize: 160,
    corner: "br",
    jpegQuality: 70,
    includeQr: false,
  });
  assert.equal(await decodeSlipTransaction(noQrSlip), null);
});

test("returns undefined (retryable) when crop preparation or fallback worker fails", async () => {
  const slip = await makePhoneSlipFixture({
    width: 1080,
    height: 2400,
    qrSize: 160,
    corner: "br",
    jpegQuality: 65,
    includeQr: false,
  });

  // Crop preparation failure after full-image pass must return undefined rather than caching null.
  assert.equal(
    await decodeSlipTransactionWithDeps(slip, {
      buildCropCandidates: async () => {
        throw new Error("sharp crop failed");
      },
    }),
    undefined
  );

  // Fallback worker failure/timeout must return undefined rather than caching null.
  let callCount = 0;
  assert.equal(
    await decodeSlipTransactionWithDeps(slip, {
      scanCandidates: async () => {
        callCount++;
        if (callCount === 1) return [];
        throw new Error("QR worker exited early");
      },
    }),
    undefined
  );
  assert.equal(callCount, 2);

  // Full-image worker failure must also return undefined.
  assert.equal(
    await decodeSlipTransactionWithDeps(slip, {
      scanCandidates: async () => {
        throw new Error("QR worker failed to start");
      },
    }),
    undefined
  );
});
