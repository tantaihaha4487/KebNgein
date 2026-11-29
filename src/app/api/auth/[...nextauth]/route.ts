import { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { publicUrl } from "@/lib/http/public-url";
import { readRequestBytes, TEXT_FORM_MAX_BYTES } from "@/lib/http/request-body";

export const GET = handlers.GET;

// Auth.js owns parsing and CSRF validation; bound its public POST input first.
export async function POST(request: NextRequest) {
  const body = await readRequestBytes(request, { maximumBytes: TEXT_FORM_MAX_BYTES });
  if (!body.ok) return body.response;
  const targetUrl =
    request.nextUrl.hostname === "0.0.0.0"
      ? publicUrl(`${request.nextUrl.pathname}${request.nextUrl.search}`, request)
      : request.url;
  return handlers.POST(new NextRequest(targetUrl, {
    method: "POST", headers: request.headers, body: body.value, signal: request.signal,
  }));
}
