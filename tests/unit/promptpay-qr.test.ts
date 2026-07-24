import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { generatePromptPayPayload, generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";

describe("generatePromptPayPayload", () => {
  test("generates a stable EMV payload for a mobile PromptPay ID without an amount", () => {
    const payload = generatePromptPayPayload("0812345678");
    assert.ok(payload.startsWith("00020101021129370016A000000677010111"));
    assert.ok(payload.length > 20);
  });

  test("including a satang amount changes the payload (dynamic QR)", () => {
    const withoutAmount = generatePromptPayPayload("0812345678");
    const withAmount = generatePromptPayPayload("0812345678", 50000);
    assert.notEqual(withoutAmount, withAmount);
    assert.ok(withAmount.includes("540"), "expect an amount field (tag 54) in the payload");
  });

  test("same target + amount produces the same payload deterministically", () => {
    const a = generatePromptPayPayload("0812345678", 12345);
    const b = generatePromptPayPayload("0812345678", 12345);
    assert.equal(a, b);
  });
});

describe("generatePromptPayQrDataUrl", () => {
  test("produces a PNG data URL", async () => {
    const dataUrl = await generatePromptPayQrDataUrl("0812345678", 10000);
    assert.ok(dataUrl.startsWith("data:image/png;base64,"));
  });
});
