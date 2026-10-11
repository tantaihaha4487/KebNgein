import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/auth/[...nextauth]/route";
import { TEXT_FORM_MAX_BYTES } from "@/lib/http/request-body";

test("Auth.js POST body limit is enforced before delegation", async () => {
  const response = await POST(new NextRequest(`${process.env.AUTH_URL}/api/auth/signout`, {
    method: "POST", body: "x".repeat(TEXT_FORM_MAX_BYTES + 1), headers: { "content-type": "application/x-www-form-urlencoded" },
  }));
  assert.equal(response.status, 413);
});

test("Auth.js CSRF and urlencoded signout still work through the bounded wrapper", async () => {
  // NextRequest normalizes loopback hostnames; use the same origin for the callback fixture.
  const base = new NextRequest(process.env.AUTH_URL!).nextUrl.origin;
  const csrf = await GET(new NextRequest(`${base}/api/auth/csrf`));
  assert.equal(csrf.status, 200);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  assert.ok(csrfToken);
  const cookie = csrf.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const response = await POST(new NextRequest(`${base}/api/auth/signout`, {
    method: "POST", headers: { cookie, "X-Auth-Return-Redirect": "1" },
    body: new URLSearchParams({ csrfToken, callbackUrl: `${base}/` }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json() as { url: string };
  assert.equal(body.url, `${base}/`);
});

test("Auth.js JSON session POST retains its CSRF payload", async () => {
  const base = new NextRequest(process.env.AUTH_URL!).nextUrl.origin;
  const csrf = await GET(new NextRequest(`${base}/api/auth/csrf`));
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  const cookie = csrf.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const response = await POST(new NextRequest(`${base}/api/auth/session`, {
    method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ csrfToken, data: {} }),
  }));
  assert.equal(response.status, 200);
  assert.equal(await response.json(), null);
});
