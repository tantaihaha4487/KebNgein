import { Buffer } from "node:buffer";

export const JSON_BODY_MAX_BYTES = 64 * 1024;
export const TEXT_FORM_MAX_BYTES = 16 * 1024;
export const UPLOAD_FORM_OVERHEAD_BYTES = 128 * 1024;
export const FORM_MAX_FIELDS = 64;
const BODY_TIMEOUT_MS = 30_000;

type ReadResult<T> = { ok: true; value: T } | { ok: false; response: Response };
type ByteLimits = { maximumBytes: number; timeoutMs?: number };

function failure(status: number, message: string): ReadResult<never> {
  return { ok: false, response: Response.json({ error: message }, { status }) };
}

function cancelBody(request: Request) {
  if (request.body && !request.body.locked) void request.body.cancel().catch(() => {});
}

/** Limit actual streamed bytes, not an untrusted Content-Length declaration. */
export async function readRequestBytes(request: Request, limits: ByteLimits): Promise<ReadResult<Uint8Array<ArrayBuffer>>> {
  const { maximumBytes, timeoutMs = BODY_TIMEOUT_MS } = limits;
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new Error("Invalid body limits");
  const declared = request.headers.get("content-length");
  if (declared && /^\d+$/.test(declared) && Number(declared) > maximumBytes) {
    cancelBody(request);
    return failure(413, "ข้อมูลคำขอมีขนาดใหญ่เกินกำหนด");
  }
  if (!request.body) return { ok: true, value: new Uint8Array(0) };
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try { reader = request.body.getReader(); }
  catch { return failure(400, "ไม่สามารถอ่านข้อมูลคำขอได้"); }
  const deadline = performance.now() + timeoutMs;
  let timedOut = false;
  const expire = () => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  };
  const timer = setTimeout(expire, timeoutMs);
  // A growing buffer bounds retained memory even if a client sends many tiny chunks.
  let buffer = new Uint8Array(Math.min(16 * 1024, maximumBytes));
  let size = 0;
  try {
    while (true) {
      // Check elapsed time as well: continuously ready chunks can delay timers.
      if (performance.now() >= deadline) expire();
      if (timedOut) return failure(408, "ส่งข้อมูลไม่สำเร็จภายในเวลาที่กำหนด กรุณาลองใหม่");
      const chunk = await reader.read();
      if (performance.now() >= deadline) expire();
      if (timedOut) return failure(408, "ส่งข้อมูลไม่สำเร็จภายในเวลาที่กำหนด กรุณาลองใหม่");
      if (chunk.done) break;
      if (chunk.value.byteLength > maximumBytes - size) {
        void reader.cancel().catch(() => {});
        return failure(413, "ข้อมูลคำขอมีขนาดใหญ่เกินกำหนด");
      }
      const needed = size + chunk.value.byteLength;
      if (needed > buffer.byteLength) {
        const grown = new Uint8Array(Math.min(maximumBytes, Math.max(needed, buffer.byteLength * 2)));
        grown.set(buffer.subarray(0, size));
        buffer = grown;
      }
      buffer.set(chunk.value, size);
      size = needed;
    }
    return { ok: true, value: buffer.subarray(0, size) };
  } catch {
    void reader.cancel().catch(() => {});
    return failure(timedOut ? 408 : 400,
      timedOut ? "ส่งข้อมูลไม่สำเร็จภายในเวลาที่กำหนด กรุณาลองใหม่" : "ไม่สามารถอ่านข้อมูลคำขอได้");
  } finally {
    clearTimeout(timer);
    try { reader.releaseLock(); } catch { /* cancellation may still be settling */ }
  }
}

export async function readJsonBody(request: Request, maximumBytes = JSON_BODY_MAX_BYTES): Promise<ReadResult<Record<string, unknown>>> {
  const mime = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (mime !== "application/json" && !/^application\/[a-z0-9.+-]+\+json$/.test(mime)) {
    cancelBody(request);
    return failure(415, "กรุณาส่งข้อมูลในรูปแบบ JSON");
  }
  const bytes = await readRequestBytes(request, { maximumBytes });
  if (!bytes.ok) return bytes;
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.value));
    if (!value || typeof value !== "object" || Array.isArray(value)) return failure(400, "ข้อมูลคำขอไม่ถูกต้อง");
    return { ok: true, value: value as Record<string, unknown> };
  } catch { return failure(400, "ข้อมูล JSON ไม่ถูกต้อง"); }
}

export async function readFormBody(request: Request, maximumBytes = TEXT_FORM_MAX_BYTES): Promise<ReadResult<FormData>> {
  const contentType = request.headers.get("content-type") ?? "";
  const mime = contentType.split(";")[0].trim().toLowerCase();
  let canonicalType = mime;
  let boundary: string | undefined;
  if (mime === "multipart/form-data") {
    const match = /(?:^|;)\s*boundary\s*=\s*(?:"([^"\r\n]*)"|([^;\s]*))/i.exec(contentType);
    boundary = match?.[1] ?? match?.[2];
    if (!boundary || boundary.length > 70 || !/^[0-9A-Za-z'()+_,\-./:=? ]+$/.test(boundary) || boundary.endsWith(" ")) {
      cancelBody(request);
      return failure(400, "รูปแบบข้อมูลฟอร์มไม่ถูกต้อง");
    }
    // Parsing and preflight must use the same boundary, including duplicate parameters.
    canonicalType = `multipart/form-data; boundary="${boundary}"`;
  } else if (mime !== "application/x-www-form-urlencoded") {
    cancelBody(request);
    return failure(415, "กรุณาส่งข้อมูลในรูปแบบฟอร์ม");
  }
  const bytes = await readRequestBytes(request, { maximumBytes });
  if (!bytes.ok) return bytes;
  if (boundary) {
    const payload = Buffer.from(bytes.value.buffer, bytes.value.byteOffset, bytes.value.byteLength);
    const marker = Buffer.from(`\r\n--${boundary}`);
    const first = Buffer.from(`--${boundary}\r\n`);
    let count = payload.subarray(0, first.length).equals(first) ? 1 : 0;
    let position = 0;
    while ((position = payload.indexOf(marker, position)) !== -1) {
      position += marker.length;
      // Only complete delimiter lines count; boundary prefixes can occur in files.
      if (payload[position] === 45 && payload[position + 1] === 45 &&
        (position + 2 === payload.length || (payload[position + 2] === 13 && payload[position + 3] === 10))) break;
      if (payload[position] === 13 && payload[position + 1] === 10 && ++count > FORM_MAX_FIELDS) {
        return failure(413, "ฟอร์มมีข้อมูลมากเกินกำหนด");
      }
    }
  }
  try {
    const value = await new Response(bytes.value, { headers: { "content-type": canonicalType } }).formData();
    let fields = 0;
    for (const [name, entry] of value) {
      if (name.length > 100 || (typeof entry === "string" ? Buffer.byteLength(entry, "utf8") > TEXT_FORM_MAX_BYTES : entry.name.length > 255)) {
        return failure(413, "ข้อมูลในฟอร์มมีขนาดใหญ่เกินกำหนด");
      }
      if (++fields > FORM_MAX_FIELDS) return failure(413, "ฟอร์มมีข้อมูลมากเกินกำหนด");
    }
    return { ok: true, value };
  } catch { return failure(400, "รูปแบบข้อมูลฟอร์มไม่ถูกต้อง"); }
}
