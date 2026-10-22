import { expect, type Page } from "@playwright/test";

export async function expectCenteredOnboardingPanel(page: Page): Promise<void> {
  const originalViewport = page.viewportSize();
  const panel = page.locator('[data-slot="card"]').first();

  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 820 ? 1180 : 1000 });
    await expect(panel).toBeVisible();
    const bounds = await panel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const clientWidth = document.documentElement.clientWidth;
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        center: rect.left + rect.width / 2,
        clientWidth,
        overflow: document.documentElement.scrollWidth - clientWidth,
      };
    });

    expect(bounds.overflow).toBeLessThanOrEqual(1);
    expect(bounds.width).toBeLessThanOrEqual(576);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.clientWidth);
    expect(Math.abs(bounds.center - bounds.clientWidth / 2)).toBeLessThanOrEqual(1);
  }

  if (originalViewport) await page.setViewportSize(originalViewport);
}
