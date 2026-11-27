import sharp from "sharp";
import jsQR from "jsqr";

export type SlipQrDecodeResult =
  | { found: true; rawPayload: string }
  | { found: false };

async function scanSharpPipeline(pipeline: sharp.Sharp): Promise<string | null> {
  const { data, info } = await pipeline
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (!info.width || !info.height) return null;
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height, {
    inversionAttempts: "attemptBoth",
  });
  const payload = decoded?.data?.trim();
  return payload ? payload : null;
}

/**
 * Decodes a QR code from an uploaded slip image buffer.
 * Tries full image first (with EXIF auto-rotation), then falls back to crops
 * targeting the right/bottom-right corner where Thai banks place Mini-QRs.
 */
export async function decodeSlipQr(buffer: Buffer): Promise<SlipQrDecodeResult> {
  try {
    const base = sharp(buffer).rotate();
    const metadata = await base.metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (width <= 0 || height <= 0) return { found: false };

    // Pass 1: full image (cap large images to 1200px wide for speed and clean QR modules)
    const fullTargetWidth = width > 1200 ? 1200 : width;
    const fullPayload = await scanSharpPipeline(
      sharp(buffer).rotate().resize({ width: fullTargetWidth, withoutEnlargement: true })
    );
    if (fullPayload) return { found: true, rawPayload: fullPayload };

    // Pass 2: bottom-right quadrant crop upscaled & normalised for small/low-contrast Mini-QRs
    const cropLeft = Math.max(0, Math.floor(width * 0.42));
    const cropTop = Math.max(0, Math.floor(height * 0.42));
    const cropWidth = width - cropLeft;
    const cropHeight = height - cropTop;
    if (cropWidth >= 32 && cropHeight >= 32) {
      const cornerPayload = await scanSharpPipeline(
        sharp(buffer)
          .rotate()
          .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
          .resize({ width: Math.max(cropWidth, 720) })
          .normalise()
      );
      if (cornerPayload) return { found: true, rawPayload: cornerPayload };
    }

    // Pass 3: right-side vertical strip fallback (some e-wallet slips place QR mid-right)
    const rightLeft = Math.max(0, Math.floor(width * 0.48));
    const rightWidth = width - rightLeft;
    if (rightWidth >= 32 && height >= 32) {
      const rightPayload = await scanSharpPipeline(
        sharp(buffer)
          .rotate()
          .extract({ left: rightLeft, top: 0, width: rightWidth, height })
          .resize({ width: Math.max(rightWidth, 720) })
          .grayscale()
          .normalise()
      );
      if (rightPayload) return { found: true, rawPayload: rightPayload };
    }

    return { found: false };
  } catch {
    return { found: false };
  }
}
