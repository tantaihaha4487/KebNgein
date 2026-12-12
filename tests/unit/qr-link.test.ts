import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaymentQrPath, isValidPaymentQrLink } from "@/lib/qr/qr-link";

process.env.AUTH_SECRET ??= "qr-link-test-secret";

const ID = "6b1cdf5a3c2feed1af788840";
const NOW = 1_800_000_000_000;
const paramsOf = (path: string) => new URL(path, "http://localhost").searchParams;

test("a signed QR link opens only its own payment, unmodified, until it expires", () => {
  const params = paramsOf(createPaymentQrPath(ID, NOW));
  assert.equal(isValidPaymentQrLink(ID, params, NOW), true);
  assert.equal(isValidPaymentQrLink("6b1cdf5a3c2feed1af788842", params, NOW), false);
  assert.equal(isValidPaymentQrLink(ID, params, NOW + 25 * 60 * 60 * 1000), false);

  const extended = new URLSearchParams(params);
  extended.set("exp", String(NOW + 365 * 24 * 60 * 60 * 1000));
  assert.equal(isValidPaymentQrLink(ID, extended, NOW), false);
  assert.equal(isValidPaymentQrLink(ID, new URLSearchParams(), NOW), false);
});
