import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { decodeSlipTransaction, parseSlipTransactionQr } from "@/lib/billing/decode-slip-transaction";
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
