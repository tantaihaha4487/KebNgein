import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaymentQrPath, isValidPaymentQrLink, paymentQrVersion } from "@/lib/qr/qr-link";

process.env.AUTH_SECRET ??= "qr-link-test-secret";

const ID = "6b1cdf5a3c2feed1af788840";
const NOW = 1_800_000_000_000;
const CHANNELS = { promptPayEnabled: true, promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" };
const VERSION = paymentQrVersion(12_500, CHANNELS);
const paramsOf = (path: string) => new URL(path, "http://localhost").searchParams;

test("a signed QR link opens only its own payment, unmodified, until it expires", () => {
  const params = paramsOf(createPaymentQrPath(ID, VERSION, NOW));
  assert.equal(isValidPaymentQrLink(ID, params, NOW), true);
  assert.equal(isValidPaymentQrLink("6b1cdf5a3c2feed1af788842", params, NOW), false);
  assert.equal(isValidPaymentQrLink(ID, params, NOW + 25 * 60 * 60 * 1000), false);

  for (const [key, value] of [["exp", String(NOW + 365 * 24 * 60 * 60 * 1000)], ["v", paymentQrVersion(1, CHANNELS)]]) {
    const altered = new URLSearchParams(params);
    altered.set(key, value);
    assert.equal(isValidPaymentQrLink(ID, altered, NOW), false, key);
  }
  assert.equal(isValidPaymentQrLink(ID, new URLSearchParams(), NOW), false);
});

test("the QR version changes with the amount or any detail of the destination", () => {
  assert.equal(paymentQrVersion(12_500, { ...CHANNELS }), VERSION);
  assert.notEqual(paymentQrVersion(12_600, CHANNELS), VERSION);
  assert.notEqual(paymentQrVersion(12_500, { ...CHANNELS, promptPayId: "0899999999" }), VERSION);
  assert.notEqual(paymentQrVersion(12_500, { ...CHANNELS, promptPayRecipientName: "คนอื่น" }), VERSION);
});
