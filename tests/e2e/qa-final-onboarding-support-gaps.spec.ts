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

test.describe("QA: final onboarding support-contact gaps", () => {
  // AppSettings is system-wide. Run both projects only with one worker so the
  // snapshot/restore fixture cannot race with another project or settings test.
  test.describe.configure({ mode: "serial" });

  test("disabled and cohort-closed pages render safe contact variants", async ({ page, context }, testInfo) => {
    test.skip(testInfo.config.workers !== 1, "system-wide AppSettings fixture requires --workers=1");

    const disabledEmail = `e2e-qa-support-disabled-${randomUUID()}@ubu.ac.th`;
    const closedEmail = `e2e-qa-support-closed-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSupportContact();
    const contactUrl = `https://support.example.invalid/kebngein-${randomUUID()}`;
    const email = `qa-contact-${randomUUID()}@example.invalid`;
    const mailto = `mailto:${email}?subject=KebNgein%20help`;
    const variants = [
      { name: "empty", value: "", kind: "none" as const },
      { name: "plain text", value: "LINE: @kebngein-e2e", kind: "text" as const },
      { name: "unsafe javascript scheme", value: "javascript:alert(1)", kind: "text" as const },
      { name: "plain email", value: email, kind: "link" as const, href: `mailto:${email}`, external: false },
      { name: "explicit mailto", value: mailto, kind: "link" as const, href: mailto, external: false },
      { name: "https link", value: contactUrl, kind: "link" as const, href: contactUrl, external: true },
    ];
    const routes = [
      {
        path: "/onboarding/disabled",
        heading: "บัญชีถูกปิดใช้งาน",
        email: disabledEmail,
        name: "QA disabled support contact",
        status: "disabled" as const,
      },
      {
        path: "/onboarding/cohort-closed",
        heading: "รุ่นนี้ปิดการใช้งานแล้ว",
        email: closedEmail,
        name: "QA closed cohort support contact",
        status: "onboarding" as const,
      },
    ];

    const visit = async (route: (typeof routes)[number], variantName: string): Promise<void> => {
      await loginAs(context, {
        email: route.email,
        name: route.name,
        status: route.status,
      });
      await page.goto(`${route.path}?qaSupport=${variantName}-${randomUUID()}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: route.heading, level: 1 })).toBeVisible();
    };

    try {
      for (const variant of variants) {
        await setSupportContact(variant.value);

        for (const route of routes) {
          await visit(route, variant.name);
          const contactLink = page.getByRole("link", { name: "ติดต่อแอดมิน" });

          if (variant.kind === "none") {
            await expect(page.getByText("ช่องทางติดต่อแอดมิน", { exact: true })).toHaveCount(0);
            await expect(contactLink).toHaveCount(0);
            continue;
          }

          if (variant.kind === "text") {
            await expect(page.getByText(variant.value, { exact: true })).toBeVisible();
            await expect(page.getByText("ช่องทางติดต่อแอดมิน", { exact: true })).toBeVisible();
            await expect(contactLink).toHaveCount(0);
            continue;
          }

          await expect(contactLink).toHaveAttribute("href", variant.href);
          await expect(page.getByText(variant.value.replace(/^mailto:/, ""), { exact: true })).toBeVisible();

          if (!variant.external) {
            await expect(contactLink).not.toHaveAttribute("target");
            await expect(contactLink).not.toHaveAttribute("rel");
            continue;
          }

          await expect(contactLink).toHaveAttribute("target", "_blank");
          await expect(contactLink).toHaveAttribute("rel", /noopener/);
          await expect(contactLink).toHaveAttribute("rel", /noreferrer/);

          await context.route("https://support.example.invalid/**", (requestRoute) =>
            requestRoute.fulfill({
              status: 200,
              contentType: "text/html",
              body: "<!doctype html><title>Mock support</title><main>Mock support page</main>",
            }),
          );
          try {
            const popupPromise = page.waitForEvent("popup");
            await contactLink.click();
            const popup = await popupPromise;
            await expect.poll(() => popup.url()).toBe(variant.href);
            await expect(popup.getByRole("main")).toHaveText("Mock support page");
            await popup.close();
          } finally {
            await context.unroute("https://support.example.invalid/**");
          }
        }
      }
    } finally {
      try {
        await restoreSupportContact(original);
      } finally {
        await deleteMockUser(disabledEmail);
        await deleteMockUser(closedEmail);
      }
    }
  });
});
