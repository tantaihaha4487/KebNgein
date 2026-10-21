import type { Page } from "@playwright/test";

/** Select a YYYY-MM-DD date through the Thai day/month/Buddhist-year controls. */
export async function setDateInput(page: Page, label: string, isoDate: string): Promise<void> {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new Error(`Expected an ISO date, received: ${isoDate}`);

  const field = page.locator("[data-date-input]").filter({ has: page.getByLabel(label) });
  await field.locator('[data-date-part="year"]').selectOption(match[1]!);
  await field.locator('[data-date-part="month"]').selectOption(match[2]!);
  await field.locator('[data-date-part="day"]').selectOption(match[3]!);
}
