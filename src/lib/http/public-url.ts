const SAFE_HOST_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function isSafeHostHeader(host: string): boolean {
  if (!host || !SAFE_HOST_PATTERN.test(host)) return false;
  const hostname = host.split(":")[0];
  if (!hostname || hostname === "0.0.0.0") return false;
  if (hostname.startsWith(".") || hostname.endsWith(".") || hostname.includes("..")) return false;
  return true;
}

/**
 * Resolves the public origin for server-generated redirects.
 * Prefers configured `APP_URL`/`AUTH_URL` to prevent Host Header Injection,
 * then falls back to validated proxy/host headers (ignoring internal `0.0.0.0`).
 */
export function resolvePublicOrigin(request: Request): string {
  const configured = process.env.APP_URL?.trim() || process.env.AUTH_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // fall through to validated headers / request.url
    }
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  const candidateHost = [forwardedHost, hostHeader].find(
    (h): h is string => Boolean(h && isSafeHostHeader(h))
  );

  if (candidateHost) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const requestProto = (() => {
      try {
        return new URL(request.url).protocol.replace(/:$/, "");
      } catch {
        return "";
      }
    })();
    const proto = forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : requestProto === "https"
        ? "https"
        : "http";
    return `${proto}://${candidateHost}`;
  }

  return new URL(request.url).origin;
}

export function publicUrl(path: string, request: Request): URL {
  return new URL(path, resolvePublicOrigin(request));
}
