import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginAs } from "./helpers/login";

test.describe("anti-indexing and LINE link preview", () => {
  test("serves /robots.txt disallowing all crawlers and explicit search/AI bots", async ({ request }) => {
    const res = await request.get("/robots.txt", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("User-Agent: *");
    expect(body).toContain("Disallow: /");
    expect(body).toContain("Googlebot");
    expect(body).toContain("GPTBot");
  });

  test("blocks search and AI crawlers with 403 and strict X-Robots-Tag", async ({ request }) => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    ]) {
      const res = await request.get("/", {
        headers: { "user-agent": ua },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(403);
      const robotsHeader = res.headers()["x-robots-tag"] ?? "";
      expect(robotsHeader).toContain("noindex");
      expect(robotsHeader).toContain("nofollow");
    }
  });

  test("allows LINE preview fetchers with OpenGraph metadata while keeping noindex", async ({ request }) => {
    for (const ua of [
      "facebookexternalhit/1.1;line-poker/1.0",
      "Linespider/1.0 Line/14.2.0",
    ]) {
      const res = await request.get("/", {
        headers: { "user-agent": ua },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(200);
      const robotsHeader = res.headers()["x-robots-tag"] ?? "";
      expect(robotsHeader).toContain("noindex");
      const html = await res.text();
      expect(html).toMatch(/<meta[^>]+name="robots"[^>]+noindex/i);
      expect(html).toMatch(/<meta[^>]+property="og:title"[^>]+KebNgein/i);
      expect(html).toMatch(/<meta[^>]+property="og:description"/i);
    }
  });

  test("preserves normal signed-out homepage and authenticated member dashboard flow", async ({ context, page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน" })).toBeVisible();
    await expect(page.getByRole("button", { name: /เข้าสู่ระบบด้วย Google/ })).toBeVisible();

    await loginAs(context, {
      email: `anti-seo-${randomUUID()}@ubu.ac.th`,
      name: "Anti-SEO Member",
      status: "active",
    });
    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "ภาพรวม" })).toBeVisible();
  });
});
