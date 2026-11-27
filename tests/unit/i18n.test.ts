import assert from "node:assert/strict";
import test from "node:test";
import manifest from "@/app/manifest";
import { formatBahtTick, formatThaiDay, formatThaiMonth } from "@/components/charts/chart-formatters";
import { formatMessage } from "@/i18n/format-message";
import { locale, productMessages } from "@/i18n/messages/th/common/product";
import { formatDateTime } from "@/lib/format-date";
import { formatBaht } from "@/lib/validation/amount";

test("message slots can repeat and reorder without replacing text inside values", () => {
  assert.equal(
    formatMessage("{{second}} / {{first}} แล้ว {{first}}", {
      first: "$& {{second}} <example>",
      second: "ขึ้นก่อน",
    }),
    "ขึ้นก่อน / $& {{second}} <example> แล้ว $& {{second}} <example>",
  );
});

test("manifest reuses the shared product copy and preserves install settings", () => {
  assert.deepEqual(manifest(), {
    name: productMessages.name,
    short_name: productMessages.shortName,
    description: productMessages.description,
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#F8FAFC",
    theme_color: "#0F172A",
    lang: locale,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
});

test("Thai chart labels, Bangkok date boundaries and baht precision stay stable", () => {
  assert.equal(formatThaiMonth("2026-12"), "ธ.ค. 69");
  assert.equal(formatThaiDay("2026-12-31T17:30:00.000Z"), "1 ม.ค.");
  assert.equal(formatBahtTick(150_000), "฿1.5k");
  assert.equal(formatBaht(150_005), "1,500.05");
  assert.match(formatDateTime("2026-12-31T17:30:00.000Z"), /1 ม\.ค\. 2570.*00:30/);
});
