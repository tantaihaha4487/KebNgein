import dns from "node:dns";
import net from "node:net";

export type SsrfFailureCode =
  | "invalid_url"
  | "https_required"
  | "credentials_forbidden"
  | "forbidden_host"
  | "private_ip"
  | "dns_failed";

export type SsrfValidationResult =
  | { ok: true; url: URL }
  | { ok: false; code: SsrfFailureCode; message: string };

export type SsrfLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const FORBIDDEN_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);
const FORBIDDEN_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

function ipv4ToUint32(ip: string): number | null {
  if (net.isIPv4(ip) === false) return null;
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function isIpv4InCidr(ipUint32: number, baseIp: string, prefixBits: number): boolean {
  const base = ipv4ToUint32(baseIp);
  if (base === null) return false;
  const mask = prefixBits === 0 ? 0 : (0xffffffff << (32 - prefixBits)) >>> 0;
  return (ipUint32 & mask) === (base & mask);
}

function isReservedIpv4Uint32(ip: number): boolean {
  return (
    isIpv4InCidr(ip, "0.0.0.0", 8) ||
    isIpv4InCidr(ip, "10.0.0.0", 8) ||
    isIpv4InCidr(ip, "100.64.0.0", 10) ||
    isIpv4InCidr(ip, "127.0.0.0", 8) ||
    isIpv4InCidr(ip, "169.254.0.0", 16) ||
    isIpv4InCidr(ip, "172.16.0.0", 12) ||
    isIpv4InCidr(ip, "192.0.0.0", 24) ||
    isIpv4InCidr(ip, "192.0.2.0", 24) ||
    isIpv4InCidr(ip, "192.168.0.0", 16) ||
    isIpv4InCidr(ip, "198.18.0.0", 15) ||
    isIpv4InCidr(ip, "198.51.100.0", 24) ||
    isIpv4InCidr(ip, "203.0.113.0", 24) ||
    isIpv4InCidr(ip, "224.0.0.0", 4) ||
    isIpv4InCidr(ip, "240.0.0.0", 4)
  );
}

function parseIpv6ToHextets(rawIp: string): number[] | null {
  const ip = rawIp.split("%")[0].toLowerCase();
  if (!net.isIPv6(ip)) return null;

  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const result: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = ipv4ToUint32(token);
        if (v4 === null) return null;
        result.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        result.push(Number.parseInt(token, 16));
      }
    }
    return result;
  };

  if (doubleColonParts.length === 1) {
    const hextets = parseSide(doubleColonParts[0]);
    return hextets && hextets.length === 8 ? hextets : null;
  }

  const left = parseSide(doubleColonParts[0]);
  const right = parseSide(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isReservedIpv6(ip: string): boolean {
  const h = parseIpv6ToHextets(ip);
  if (!h) return true;

  // :: (unspecified) and ::1 (loopback)
  const isAllZeroPrefix = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
  if (isAllZeroPrefix && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::ffff:0:0:0/96 (IPv4-translated)
  if ((isAllZeroPrefix && h[5] === 0xffff) || (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0)) {
    const v4 = ((h[6] << 16) | h[7]) >>> 0;
    return isReservedIpv4Uint32(v4);
  }

  // 64:ff9b::/96 (NAT64 well-known prefix)
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    const v4 = ((h[6] << 16) | h[7]) >>> 0;
    return isReservedIpv4Uint32(v4);
  }

  // fc00::/7 (unique local)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((h[0] & 0xff00) === 0xff00) return true;
  // 100::/64 (discard-only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
  // 2001:db8::/32 (documentation)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;

  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().split("%")[0];
  const v4 = ipv4ToUint32(ip);
  if (v4 !== null) {
    return isReservedIpv4Uint32(v4);
  }
  if (net.isIPv6(ip)) {
    return isReservedIpv6(ip);
  }
  return true;
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

const defaultLookup: SsrfLookupFn = (hostname) => dns.promises.lookup(hostname, { all: true });

export async function validateExternalEndpointUrl(
  rawUrl: string,
  deps?: { lookup?: SsrfLookupFn },
): Promise<SsrfValidationResult> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, code: "invalid_url", message: "Endpoint URL is required" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: "invalid_url", message: "Endpoint URL is invalid" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, code: "https_required", message: "Only HTTPS endpoints are allowed" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, code: "credentials_forbidden", message: "Credentials in URL are not allowed" };
  }

  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!host) {
    return { ok: false, code: "invalid_url", message: "Endpoint hostname is missing" };
  }

  if (FORBIDDEN_HOSTNAMES.has(host) || FORBIDDEN_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return { ok: false, code: "forbidden_host", message: "Local or internal hostnames are not allowed" };
  }

  if (net.isIP(host.split("%")[0])) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, code: "private_ip", message: "Private or reserved IP addresses are not allowed" };
    }
    return { ok: true, url: parsed };
  }

  const lookup = deps?.lookup ?? defaultLookup;
  let records: Array<{ address: string }>;
  try {
    records = await lookup(host);
  } catch {
    return { ok: false, code: "dns_failed", message: "Failed to resolve endpoint hostname" };
  }

  if (!records || records.length === 0) {
    return { ok: false, code: "dns_failed", message: "Endpoint hostname resolved to no addresses" };
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      return { ok: false, code: "private_ip", message: "Endpoint resolves to a private or reserved IP address" };
    }
  }

  return { ok: true, url: parsed };
}
