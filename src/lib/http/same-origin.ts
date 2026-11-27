import { httpSameOriginMessages as messages } from "@/i18n/messages/th/errors/http";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

/** Hosts this deployment answers on: the request's own host plus the configured public URLs. */
function allowedHosts(request: Request): Set<string> {
  const hosts = new Set<string>();
  // Same precedence Next.js uses for Server Action origin checks. A browser cannot
  // set these headers on a cross-site form post, so they can't be used to forge a match.
  const requestHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
    ?.split(",")[0]
    .trim()
    .toLowerCase();
  if (requestHost) hosts.add(requestHost);
  for (const configured of [process.env.APP_URL, process.env.AUTH_URL]) {
    const host = hostOf(configured);
    if (host) hosts.add(host);
  }
  return hosts;
}

/**
 * CSRF guard for cookie-authorized state changes. The Auth.js session cookie is
 * SameSite=Lax, which stops cross-site posts but trusts every origin on the same
 * registrable domain — so a sibling subdomain could otherwise submit an admin form
 * in a signed-in admin's browser. Returns a 403 response to send, or null to proceed.
 *
 * Browsers send Sec-Fetch-Site (and Origin) on every form/fetch POST; when present,
 * anything but this exact origin is refused. Requests carrying neither header can't
 * come from a browser page, so they hold no ambient cookie authority to abuse.
 */
export function rejectCrossSiteRequest(request: Request): Response | null {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return null;

  const deny = () =>
    Response.json({ error: messages.error }, { status: 403 });

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") return deny();

  const origin = request.headers.get("origin");
  if (origin !== null) {
    const originHost = origin === "null" ? null : hostOf(origin);
    if (!originHost || !allowedHosts(request).has(originHost)) return deny();
  }

  return null;
}
