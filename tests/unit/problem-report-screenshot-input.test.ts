import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { REPORT_SCREENSHOT_MAX_BYTES } from "@/lib/problem-reports/screenshot-contract";
import { normalizeReportScreenshot, readNewReport } from "@/lib/problem-reports/screenshot-input";

const endpoint = "http://localhost.test/api/member/problem-reports";

async function png() {
  return sharp({
    create: { width: 16, height: 12, channels: 3, background: "#2984b5" },
  }).png().toBuffer();
}

function formFor(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData();
  form.set("category", "other");
  form.set("details", " รายละเอียด ");
  form.set("paymentId", "");
  form.set("screenshot", new Blob([bytes], { type: "image/png" }), "screen.png");
  return form;
}

test("new report keeps the JSON contract when no screenshot was sent", async () => {
  const result = await readNewReport(new Request(endpoint, {
    method: "POST",
    body: JSON.stringify({ category: "account", details: " screen " }),
  }));
  assert.deepEqual(result, { input: { category: "account", details: "screen" } });
});

test("new report multipart decodes and saves a sanitized static WebP", async () => {
  const result = await readNewReport(new Request(endpoint, {
    method: "POST", body: formFor(Uint8Array.from(await png())),
  }));
  assert.ok(!("error" in result));
  assert.equal(result.input.details, "รายละเอียด");
  assert.ok(result.screenshotBytes);
  const metadata = await sharp(result.screenshotBytes).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 16);
  assert.equal(metadata.height, 12);
  assert.equal(metadata.exif, undefined);
});

test("a JPEG below the upload limit still fits when lossless WebP would expand", async () => {
  const width = 1600;
  const height = 1200;
  const pixels = Buffer.alloc(width * height * 3);
  let seed = 1900;
  for (let i = 0; i < pixels.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    pixels[i] = seed & 0xff;
  }
  const jpeg = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 83 })
    .withExif({ IFD0: { Artist: "Synthetic test fixture" } })
    .toBuffer();
  assert.ok(jpeg.length <= REPORT_SCREENSHOT_MAX_BYTES);
  assert.ok((await sharp(jpeg).metadata()).exif);
  assert.ok((await sharp(jpeg).webp({ lossless: true }).toBuffer()).length > REPORT_SCREENSHOT_MAX_BYTES);

  const form = formFor(Uint8Array.from(await png()));
  form.set("screenshot", new Blob([Uint8Array.from(jpeg)], { type: "image/jpeg" }), "screen.jpg");
  const result = await readNewReport(new Request(endpoint, { method: "POST", body: form }));
  assert.ok(!("error" in result));
  assert.ok(result.screenshotBytes);
  assert.ok(result.screenshotBytes.length <= REPORT_SCREENSHOT_MAX_BYTES);
  const metadata = await sharp(result.screenshotBytes).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.width, width);
  assert.equal(metadata.height, height);
});

test("screenshot validation rejects unsupported and unreadable images", async () => {
  assert.deepEqual(await normalizeReportScreenshot(Buffer.alloc(0)), { error: "invalid" });
  assert.deepEqual(await normalizeReportScreenshot(Buffer.from("ordinary plain text")), { error: "invalid" });
  assert.deepEqual(await normalizeReportScreenshot((await png()).subarray(0, 24)), { error: "invalid" });
  const encoded = await sharp({
    create: { width: 4100, height: 4100, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  assert.deepEqual(await normalizeReportScreenshot(encoded), { error: "invalid" });
});

test("multipart reader enforces request bytes without Content-Length and bounds the file itself", async () => {
  const enormous = new Request(endpoint, {
    method: "POST", body: formFor(new Uint8Array(REPORT_SCREENSHOT_MAX_BYTES + 32 * 1024)),
  });
  assert.equal(enormous.headers.has("Content-Length"), false);
  assert.deepEqual(await readNewReport(enormous), { error: "tooLarge" });
  const oversizedFile = new Request(endpoint, {
    method: "POST", body: formFor(new Uint8Array(REPORT_SCREENSHOT_MAX_BYTES + 1)),
  });
  assert.deepEqual(await readNewReport(oversizedFile), { error: "tooLarge" });
});

test("multipart rejects duplicate fields or extra identity fields", async () => {
  const bytes = Uint8Array.from(await png());
  const duplicate = formFor(bytes);
  duplicate.append("screenshot", new Blob([bytes], { type: "image/png" }), "other.png");
  assert.deepEqual(await readNewReport(new Request(endpoint, { method: "POST", body: duplicate })), { error: "invalid" });
  const extraField = formFor(bytes);
  extraField.set("userId", "ignored");
  assert.deepEqual(await readNewReport(new Request(endpoint, { method: "POST", body: extraField })), { error: "invalidNew" });
});
