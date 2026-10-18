import { expect, type Locator } from "@playwright/test";

/**
 * Clicks a dialog trigger until its dialog is visible, absorbing the hydration race where
 * a click lands before React has attached the handler.
 *
 * Checks the target before every retry: when the dialog opens slower than one attempt's
 * wait (e.g. a preview request), a blind re-click lands on the now-open modal's overlay
 * and blocks on actionability until the whole retry budget is spent.
 */
export async function clickUntilVisible(trigger: Locator, target: Locator): Promise<void> {
  await expect(async () => {
    if (!(await target.isVisible())) await trigger.click({ timeout: 2000 });
    await expect(target).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}
