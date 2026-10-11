import { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { readRequestBytes, TEXT_FORM_MAX_BYTES } from "@/lib/http/request-body";

export const GET = handlers.GET;

// Auth.js owns parsing and CSRF validation; bound its public POST input first.
export async function POST(request: NextRequest) {
  const body = await readRequestBytes(request, { maximumBytes: TEXT_FORM_MAX_BYTES });
  if (!body.ok) return body.response;
  return handlers.POST(new NextRequest(request.url, {
    method: "POST", headers: request.headers, body: body.value, signal: request.signal,
  }));
}
