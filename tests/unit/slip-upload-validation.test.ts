import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateSlipFile } from "@/lib/validation/slip-upload";

// Minimal valid 1x1 transparent PNG — enough for file-type's magic-byte sniffing.
const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("validateSlipFile", () => {
  test("accepts a real PNG and returns its sniffed mime type + hash", async () => {
    const buffer = Buffer.from(PNG_1X1_BASE64, "base64");
    const result = await validateSlipFile(buffer);
    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.mimeType, "image/png");
      assert.equal(result.fileHash.length, 64); // sha256 hex digest
    }
  });

  test("rejects an empty buffer", async () => {
    const result = await validateSlipFile(Buffer.alloc(0));
    assert.equal(result.valid, false);
  });

  test("rejects a non-image buffer even if named like an image", async () => {
    const buffer = Buffer.from("this is definitely not an image", "utf8");
    const result = await validateSlipFile(buffer);
    assert.equal(result.valid, false);
  });

  test("rejects a file over the 5 MB limit even with a valid image header", async () => {
    const pngHeader = Buffer.from(PNG_1X1_BASE64, "base64");
    const oversized = Buffer.concat([pngHeader, Buffer.alloc(6 * 1024 * 1024)]);
    const result = await validateSlipFile(oversized);
    assert.equal(result.valid, false);
  });

  test("same bytes always hash identically (duplicate-detection precondition)", async () => {
    const buffer = Buffer.from(PNG_1X1_BASE64, "base64");
    const first = await validateSlipFile(buffer);
    const second = await validateSlipFile(Buffer.from(buffer));
    assert.equal(first.valid, true);
    assert.equal(second.valid, true);
    if (first.valid && second.valid) {
      assert.equal(first.fileHash, second.fileHash);
    }
  });
});
