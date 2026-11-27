import { describe, test } from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import sharp from "sharp";
import {
  buildBotMiniQrPayload,
  computeCrc16CcittFalse,
  parseBotMiniQr,
} from "@/lib/validation/bot-mini-qr";
import { decodeSlipQr } from "@/lib/validation/decode-slip-qr";

describe("BOT Mini-QR parser", () => {
  test("parses valid BOT Mini-QR payload with CRC", () => {
    const payload = buildBotMiniQrPayload("004", "20261126000001ABC");
    const result = parseBotMiniQr(payload);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.sendingBank, "004");
      assert.equal(result.transRef, "20261126000001ABC");
      assert.equal(result.countryCode, "TH");
    }
  });

  test("rejects corrupted CRC", () => {
    const payload = buildBotMiniQrPayload("014", "20261126REF9999");
    const tampered = `${payload.slice(0, -4)}0000`;
    const result = parseBotMiniQr(tampered);
    assert.deepEqual(result, { ok: false, reason: "invalid_crc" });
  });

  test("rejects PromptPay receive QR (not BOT Mini-QR)", () => {
    const base = "00020101021129370016A000000677010111011300668123456785802TH53037646304";
    const promptPayPayload = `${base}${computeCrc16CcittFalse(base)}`;
    const result = parseBotMiniQr(promptPayPayload);
    assert.deepEqual(result, { ok: false, reason: "not_bot_mini_qr" });
  });

  test("rejects URL QR", () => {
    const result = parseBotMiniQr("https://example.com/pay/123");
    assert.deepEqual(result, { ok: false, reason: "not_bot_mini_qr" });
  });
});

describe("decodeSlipQr", () => {
  test("decodes BOT Mini-QR from a full slip-sized PNG with corner QR", async () => {
    const payload = buildBotMiniQrPayload("004", "20261126CORNER99");
    const qrBuffer = await QRCode.toBuffer(payload, { width: 220, margin: 2 });

    // Compose a 900x1400 slip-like canvas with the QR placed in the bottom-right corner
    const slipBuffer = await sharp({
      create: {
        width: 900,
        height: 1400,
        channels: 4,
        background: { r: 248, g: 250, b: 252, alpha: 1 },
      },
    })
      .composite([{ input: qrBuffer, left: 640, top: 1080 }])
      .png()
      .toBuffer();

    const decoded = await decodeSlipQr(slipBuffer);
    assert.equal(decoded.found, true);
    if (decoded.found) {
      assert.equal(decoded.rawPayload, payload);
      const parsed = parseBotMiniQr(decoded.rawPayload);
      assert.equal(parsed.ok, true);
    }
  });

  test("returns found: false on blank image without QR", async () => {
    const blank = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const decoded = await decodeSlipQr(blank);
    assert.deepEqual(decoded, { found: false });
  });
});
