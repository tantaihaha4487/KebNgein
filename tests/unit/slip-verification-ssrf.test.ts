import assert from "node:assert/strict";
import test from "node:test";
import {
  isPrivateOrReservedIp,
  validateExternalEndpointUrl,
} from "@/lib/slip-verification/ssrf-guard";

test("isPrivateOrReservedIp detects private, loopback, link-local, CGNAT, and IPv4-mapped IPv6 ranges", () => {
  const blocked = [
    "127.0.0.1",
    "127.255.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1%eth0",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ["8.8.8.8", "1.1.1.1", "172.32.0.1", "203.150.10.20", "2606:4700:4700::1111"];
  for (const ip of allowed) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test("validateExternalEndpointUrl rejects non-HTTPS, credentials, local hosts, and private DNS targets", async () => {
  const publicLookup = async () => [{ address: "93.184.216.34" }];

  assert.equal((await validateExternalEndpointUrl("", { lookup: publicLookup })).ok, false);
  assert.equal((await validateExternalEndpointUrl("not-a-url", { lookup: publicLookup })).code, "invalid_url");
  assert.equal((await validateExternalEndpointUrl("http://example.com/verify", { lookup: publicLookup })).code, "https_required");
  assert.equal((await validateExternalEndpointUrl("https://user:pass@example.com/verify", { lookup: publicLookup })).code, "credentials_forbidden");
  assert.equal((await validateExternalEndpointUrl("https://localhost/verify", { lookup: publicLookup })).code, "forbidden_host");
  assert.equal((await validateExternalEndpointUrl("https://slip.internal/verify", { lookup: publicLookup })).code, "forbidden_host");
  assert.equal((await validateExternalEndpointUrl("https://127.0.0.1/verify", { lookup: publicLookup })).code, "private_ip");
  assert.equal((await validateExternalEndpointUrl("https://169.254.169.254/latest", { lookup: publicLookup })).code, "private_ip");
  assert.equal((await validateExternalEndpointUrl("https://[::1]/verify", { lookup: publicLookup })).code, "private_ip");

  const mixedDns = await validateExternalEndpointUrl("https://rebind.example.com/verify", {
    lookup: async () => [{ address: "93.184.216.34" }, { address: "10.0.0.5" }],
  });
  assert.equal(mixedDns.ok, false);
  if (!mixedDns.ok) assert.equal(mixedDns.code, "private_ip");

  const dnsError = await validateExternalEndpointUrl("https://unknown.example.com/verify", {
    lookup: async () => {
      throw new Error("ENOTFOUND");
    },
  });
  assert.equal(dnsError.ok, false);
  if (!dnsError.ok) assert.equal(dnsError.code, "dns_failed");
});

test("validateExternalEndpointUrl allows valid public HTTPS endpoints", async () => {
  const result = await validateExternalEndpointUrl("https://verify.example.com/api/slip", {
    lookup: async () => [{ address: "104.18.2.10" }],
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.url.hostname, "verify.example.com");
  }
});
