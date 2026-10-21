import { expect, type Locator, type Page } from "@playwright/test";

/** Verifies that repeated forward and reverse tabbing never reaches page content behind a modal. */
export async function expectDialogFocusContained(page: Page, dialog: Locator) {
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  for (const key of ["Tab", "Shift+Tab"] as const) {
    for (let index = 0; index < 12; index += 1) {
      await page.keyboard.press(key);
      await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
  }
}
