import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number.parseInt(segment, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }
  const mappedPrefix = "::ffff:";
  if (normalized.startsWith(mappedPrefix)) {
    const v4 = normalized.slice(mappedPrefix.length);
    if (isIP(v4) === 4) return isPrivateIpv4(v4);
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "ip6-localhost"]);

/** Static URL validation (syntax, HTTPS-only, no embedded credentials, no private literal IPs). */
export function validateExternalApiUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: "กรุณาระบุ URL ของ Custom API" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "รูปแบบ URL ของ Custom API ไม่ถูกต้อง" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Custom API URL ต้องใช้โปรโตคอล HTTPS เท่านั้น" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "ไม่อนุญาตให้ฝังรหัสผ่านใน URL" };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return { ok: false, error: "ไม่อนุญาตให้ใช้โฮสต์ภายในเครือข่าย" };
  }
  if (isIP(host) !== 0 && isBlockedIpAddress(host)) {
    return { ok: false, error: "ไม่อนุญาตให้ใช้ IP ภายในเครือข่าย" };
  }
  return { ok: true, url: parsed };
}

/** Runtime SSRF check including DNS resolution before making outbound HTTP requests. */
export async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  const validated = validateExternalApiUrl(rawUrl);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  const host = validated.url.hostname;
  if (isIP(host) === 0) {
    const records = await lookup(host, { all: true });
    if (records.length === 0 || records.some((r) => isBlockedIpAddress(r.address))) {
      throw new Error("Custom API host resolves to a restricted network address");
    }
  }
  return validated.url;
}
