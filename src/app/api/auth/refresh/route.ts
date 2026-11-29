import { NextRequest, NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { homePathFor } from "@/lib/auth/home-path";
import { publicUrl } from "@/lib/http/public-url";

/**
 * Server components see fresh claims (the jwt callback re-reads the DB) but cannot
 * write cookies, while middleware routes on the cookie alone. A page that finds the
 * user newly active and redirects straight to /dashboard would bounce off middleware
 * back to the stale status page, forever. Pages send that redirect here instead: this
 * re-issues the cookie from the DB, then sends the user wherever their fresh status
 * belongs. /api/auth/* is public in middleware, so the stale cookie can't intercept it.
 *
 * The destination is derived from the session, never from the request, so this can't
 * be used as an open redirect.
 */
export async function GET(request: NextRequest) {
  const session = await unstable_update({});
  const destination = session?.user ? homePathFor(session.user) : "/";
  return NextResponse.redirect(publicUrl(destination, request));
}
