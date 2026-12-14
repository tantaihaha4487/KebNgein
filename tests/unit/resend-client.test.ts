import { test } from "node:test";
import assert from "node:assert/strict";
import { sendEmail } from "@/lib/email/resend-client";
import { PROMPTPAY_QR_CID } from "@/lib/email/render-notification";

test("Resend SDK serializes the QR's inline CID, MIME type, and base64 content", async (t) => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.EMAIL_FROM;
  process.env.RESEND_API_KEY = "re_fake_offline_test";
  process.env.EMAIL_FROM = "KebNgein <sender@example.com>";
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousFrom;
  });
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const html = `<img src="cid:${PROMPTPAY_QR_CID}">`;
  // Intercept the actual SDK HTTP boundary: this test never calls the Resend API.
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string | URL | Request, options?: RequestInit) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("Idempotency-Key"), "offline-test-1");
    const body = JSON.parse(String(options?.body));
    assert.equal(body.html, html);
    assert.deepEqual(body.attachments, [{
      filename: "promptpay-qr.png",
      content: png.toString("base64"),
      content_type: "image/png",
      content_id: PROMPTPAY_QR_CID,
    }]);
    return new Response(JSON.stringify({ id: "offline-message-id" }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  });
  const result = await sendEmail({
    idempotencyKey: "offline-test-1",
    to: "member@example.com", subject: "QR", html, text: "PromptPay",
    attachments: [{ filename: "promptpay-qr.png", content: png, content_type: "image/png", content_id: PROMPTPAY_QR_CID }],
  });
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.deepEqual(result, { providerMessageId: "offline-message-id" });
});
