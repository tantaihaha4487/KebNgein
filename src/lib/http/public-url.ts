/**
 * Builds a public redirect URL from proxy headers (`x-forwarded-proto`, `x-forwarded-host`)
 * or configured `APP_URL`/`AUTH_URL`, avoiding internal container hosts like `0.0.0.0:3000`.
 */
export function resolvePublicOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  const candidateHost = forwardedHost || hostHeader;

  if (candidateHost && !candidateHost.startsWith("0.0.0.0")) {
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

  const configured = process.env.APP_URL?.trim() || process.env.AUTH_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to request.url
    }
  }

  return new URL(request.url).origin;
}

export function publicUrl(path: string, request: Request): URL {
  return new URL(path, resolvePublicOrigin(request));
}
