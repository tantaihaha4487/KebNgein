import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { connectE2eDb } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

type SupportContactSnapshot = {
  exists: boolean;
  supportContact: string;
};

async function snapshotSupportContact(): Promise<SupportContactSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
  return {
    exists: Boolean(settings),
    supportContact: settings?.supportContact ?? "",
  };
}

async function setSupportContact(supportContact: string): Promise<void> {
  await connectE2eDb();
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    { $set: { supportContact } },
    { upsert: true },
  );
}

async function restoreSupportContact(snapshot: SupportContactSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    { $set: { supportContact: snapshot.supportContact } },
    { upsert: true },
  );
}

test.describe("QA: onboarding support-contact variants", () => {
  // AppSettings is a system-wide singleton. Run the mutation once on desktop so
  // the desktop/mobile projects cannot race while this file exercises it.
  test.describe.configure({ mode: "serial" });

  test("disabled account renders each configured support-contact form", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings contact fixture — run once");

    const email = `e2e-qa-support-contact-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSupportContact();

    const visitDisabledPage = async (): Promise<void> => {
      await page.goto(`/onboarding/disabled?qaContact=${randomUUID()}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "บัญชีถูกปิดใช้งาน", level: 1 })).toBeVisible();
    };

    try {
      await loginAs(context, {
        email,
        name: "E2E QA Support Contact",
        status: "disabled",
      });

      await setSupportContact("");
      await visitDisabledPage();
      await expect(page.getByText("ช่องทางติดต่อแอดมิน", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /ติดต่อแอดมิน/ })).toHaveCount(0);

      const plainText = "LINE: @kebngein-e2e";
      await setSupportContact(plainText);
      await visitDisabledPage();
      await expect(page.getByText(plainText, { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: /ติดต่อแอดมิน/ })).toHaveCount(0);

      const plainEmail = `qa-support-${randomUUID()}@example.invalid`;
      await setSupportContact(plainEmail);
      await visitDisabledPage();
      const emailLink = page.getByRole("link", { name: "ติดต่อแอดมิน" });
      await expect(emailLink).toHaveAttribute("href", `mailto:${plainEmail}`);
      await expect(emailLink).not.toHaveAttribute("target");

      const explicitMailto = `mailto:qa-support-${randomUUID()}@example.invalid?subject=KebNgein%20help`;
      await setSupportContact(explicitMailto);
      await visitDisabledPage();
      const mailtoLink = page.getByRole("link", { name: "ติดต่อแอดมิน" });
      await expect(mailtoLink).toHaveAttribute("href", explicitMailto);
      await expect(mailtoLink).not.toHaveAttribute("target");

      const httpsContact = `https://support.example.invalid/kebngein-${randomUUID()}`;
      await setSupportContact(httpsContact);
      await visitDisabledPage();
      const externalLink = page.getByRole("link", { name: "ติดต่อแอดมิน" });
      await expect(externalLink).toHaveAttribute("href", httpsContact);
      await expect(externalLink).toHaveAttribute("target", "_blank");
      await expect(externalLink).toHaveAttribute("rel", /noopener/);
      await expect(externalLink).toHaveAttribute("rel", /noreferrer/);

      // Keep the browser from making an external request while still verifying
      // that the target opens the configured URL in a new tab. The fulfilled
      // response preserves the requested URL so the popup can be inspected.
      await context.route("https://support.example.invalid/**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "<!doctype html><title>Mock support</title><main>Mock support page</main>",
        }),
      );
      try {
        const popupPromise = page.waitForEvent("popup");
        await externalLink.click();
        const popup = await popupPromise;
        await expect.poll(() => popup.url()).toBe(httpsContact);
        await expect(popup.getByRole("main")).toHaveText("Mock support page");
        await popup.close();
      } finally {
        await context.unroute("https://support.example.invalid/**");
      }
    } finally {
      try {
        await restoreSupportContact(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });
});
