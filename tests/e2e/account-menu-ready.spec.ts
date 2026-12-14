import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { problemReportMessages as m } from "@/i18n/messages/th/common/problem-reports";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

// Regression for #48: the server-rendered button looked ready while its first click did nothing.
test("account menu cannot be pressed before it is ready, then opens on the first click", async ({ page, context }) => {
  const email = `e2e-account-menu-${randomUUID()}@ubu.ac.th`;
  await loginAs(context, { email, name: "สมาชิกทดสอบเมนู", status: "active" });

  let releaseScripts = () => {};
  const scriptsReleased = new Promise<void>((resolve) => { releaseScripts = resolve; });
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await scriptsReleased;
    await route.continue();
  });

  try {
    await page.goto("/dashboard", { waitUntil: "commit" });
    const button = page.getByRole("button", { name: m.accountMenu });
    const item = page.getByRole("menuitem", { name: m.memberMenu });

    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await button.click({ force: true });
    await expect(item).toHaveCount(0);

    releaseScripts();
    await expect(button).toBeEnabled();
    // The early press must not be replayed, or the next one would close the menu.
    await expect(item).toHaveCount(0);
    await button.click();
    await item.click();
    await expect(page).toHaveURL(/\/support$/);
  } finally {
    releaseScripts();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await deleteMockUser(email);
  }
});
