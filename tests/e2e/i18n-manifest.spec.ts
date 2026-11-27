import { expect, test } from "@playwright/test";

test("signed-out Thai homepage advertises one usable install manifest", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน" })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");

  const manifestResponse = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(manifestResponse.status()).toBe(200);
  expect(manifestResponse.headers()["content-type"]).toContain("application/manifest+json");
  expect(await manifestResponse.json()).toMatchObject({
    name: "KebNgein เก็บเงิน",
    short_name: "KebNgein",
    start_url: "/dashboard",
    lang: "th",
  });
});
