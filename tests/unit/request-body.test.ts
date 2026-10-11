import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { FORM_MAX_FIELDS, readFormBody, readJsonBody, readRequestBytes, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";

function streamRequest(chunks: Uint8Array[], contentLength?: string) {
  let cancelled = false;
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { if (sent < chunks.length) controller.enqueue(chunks[sent++]); else controller.close(); },
    cancel() { cancelled = true; },
  });
  const request = new Request("http://127.0.0.1/fixture", {
    method: "POST", body: stream, duplex: "half",
    headers: { "content-type": "application/json", ...(contentLength ? { "content-length": contentLength } : {}) },
  } as RequestInit);
  return { request, cancelled: () => cancelled, sent: () => sent };
}

describe("bounded request bodies", () => {
  test("stops a chunked body when actual bytes exceed the limit", async () => {
    const f = streamRequest(Array.from({ length: 20 }, () => new Uint8Array(100)));
    const result = await readRequestBytes(f.request, { maximumBytes: 250 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 413);
    assert.equal(f.cancelled(), true);
    assert.ok(f.sent() < 20);
  });

  test("a lying Content-Length cannot bypass the streamed-byte limit", async () => {
    const f = streamRequest([new Uint8Array(200), new Uint8Array(200)], "1");
    const result = await readRequestBytes(f.request, { maximumBytes: 250 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 413);
  });

  test("an oversized declared length is rejected before parsing", async () => {
    const f = streamRequest([new Uint8Array(10)], "1000");
    const result = await readRequestBytes(f.request, { maximumBytes: 250 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 413);
    assert.equal(f.cancelled(), true);
  });

  test("many tiny chunks are joined correctly up to the exact byte limit", async () => {
    const json = JSON.stringify({ message: "ภาษาไทย" });
    const bytes = new TextEncoder().encode(json);
    const f = streamRequest(Array.from(bytes, (byte) => Uint8Array.of(byte)));
    const result = await readJsonBody(f.request, bytes.byteLength);
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.value, { message: "ภาษาไทย" });
  });

  test("an incomplete slow body times out and is cancelled", async () => {
    let cancelled = false;
    const request = new Request("http://127.0.0.1/fixture", {
      method: "POST", body: new ReadableStream({ cancel() { cancelled = true; } }), duplex: "half",
    } as RequestInit);
    const result = await readRequestBytes(request, { maximumBytes: 100, timeoutMs: 10 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 408);
    assert.equal(cancelled, true);
  });

  test("100,000 single-byte chunks retain their contents", async () => {
    let sent = 0;
    const request = new Request("http://127.0.0.1/fixture", {
      method: "POST", duplex: "half", body: new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent < 100_000) controller.enqueue(Uint8Array.of(sent++ % 256));
          else controller.close();
        },
      }),
    } as RequestInit);
    const result = await readRequestBytes(request, { maximumBytes: 100_000 });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.value.length, 100_000);
      for (let i = 0; i < result.value.length; i++) assert.equal(result.value[i], i % 256);
    }
  });

  test("ready chunks cannot postpone the elapsed body deadline", async () => {
    let cancelled = false;
    const request = new Request("http://127.0.0.1/fixture", {
      method: "POST", duplex: "half", body: new ReadableStream<Uint8Array>({
        pull(controller) {
          const until = performance.now() + 1;
          while (performance.now() < until) { /* simulate continuously ready work */ }
          controller.enqueue(Uint8Array.of(1));
        },
        cancel() { cancelled = true; },
      }),
    } as RequestInit);
    const result = await readRequestBytes(request, { maximumBytes: 100_000, timeoutMs: 10 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 408);
    assert.equal(cancelled, true);
  });

  test("malformed JSON, non-object values and wrong MIME are rejected", async () => {
    for (const body of ["{", "null", "[]", "1"]) {
      const result = await readJsonBody(new Request("http://127.0.0.1/fixture", { method: "POST", body, headers: { "content-type": "application/json" } }));
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.response.status, 400);
    }
    const wrongMime = await readJsonBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }));
    assert.equal(wrongMime.ok, false);
    if (!wrongMime.ok) assert.equal(wrongMime.response.status, 415);
  });

  test("multipart upload keeps the existing 4 MB file limit and Thai OCR fields", async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(SLIP_MAX_SIZE_BYTES)], "สลิป.png", { type: "image/png" }));
    form.set("ocrRawText", "ก".repeat(5000));
    form.set("paidAmountBaht", "100.00");
    const result = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: form }), SLIP_MAX_SIZE_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal((result.value.get("file") as File).size, SLIP_MAX_SIZE_BYTES);
      assert.equal(result.value.get("ocrRawText"), "ก".repeat(5000));
    }
  });

  test("excessive multipart parts and oversized text values are rejected", async () => {
    const form = new FormData();
    for (let i = 0; i <= FORM_MAX_FIELDS; i++) form.append(`f${i}`, "x");
    const result = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: form }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.response.status, 413);
    const text = new FormData();
    text.set("note", "x".repeat(20_000));
    const large = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: text }), 100_000);
    assert.equal(large.ok, false);
    if (!large.ok) assert.equal(large.response.status, 413);
  });

  test("non-delimiter boundary prefixes do not inflate multipart field counts", async () => {
    const boundary = "fixture-boundary";
    const contentType = `multipart/form-data; boundary=${boundary}`;
    const prefixes = `\r\n--${boundary}X`.repeat(100);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.bin"\r\nContent-Type: application/octet-stream\r\n\r\n${prefixes}\r\n--${boundary}--\r\n`;
    // Parser compatibility is established against the same native parser used by the helper.
    let native: FormData | undefined;
    try { native = await new Response(body, { headers: { "content-type": contentType } }).formData(); }
    catch { /* Some native parsers reject these otherwise incomplete delimiters. */ }
    const result = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body, headers: { "content-type": contentType } }));
    if (native) {
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(await (result.value.get("file") as File).text(), await (native.get("file") as File).text());
    } else {
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.response.status, 400);
    }
    const epilogue = `--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\nok\r\n--${boundary}--\r\n${prefixes}`;
    const parsed = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: epilogue, headers: { "content-type": contentType } }));
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.value.get("note"), "ok");
  });

  test("urlencoded forms are preserved and malformed multipart is rejected", async () => {
    const result = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: new URLSearchParams({ studentId: "65000000001" }) }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.value.get("studentId"), "65000000001");
    const bad = await readFormBody(new Request("http://127.0.0.1/fixture", { method: "POST", body: "garbage", headers: { "content-type": "multipart/form-data" } }));
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.response.status, 400);
  });
});
