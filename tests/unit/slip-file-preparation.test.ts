import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isCurrentSlipFileSelection, prepareSlipFileForUpload } from "@/components/member/slip-file-preparation";

const original = { name: "original.png" } as File;
const compressed = { name: "compressed.png" } as File;

describe("slip file preparation", () => {
  it("uses the compressed file when preparation succeeds for the current selection", async () => {
    const prepared = await prepareSlipFileForUpload(original, async () => compressed, () => true);
    assert.equal(prepared, compressed);
  });

  it("keeps the original file when compression fails for the current selection", async () => {
    const prepared = await prepareSlipFileForUpload(
      original,
      async () => { throw new Error("compression failed"); },
      () => true
    );
    assert.equal(prepared, original);
  });

  it("discards a slower result after the member selects another file", async () => {
    let resolveCompression!: (file: File) => void;
    const compression = new Promise<File>((resolve) => {
      resolveCompression = resolve;
    });
    const selectedId = 1;
    let currentId = selectedId;
    const preparation = prepareSlipFileForUpload(
      original,
      () => compression,
      () => isCurrentSlipFileSelection(selectedId, currentId)
    );

    currentId = 2;
    resolveCompression(compressed);
    assert.equal(await preparation, null);
  });
});
