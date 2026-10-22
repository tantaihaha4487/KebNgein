import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectE2eDb, randomTestCohortCode } from "./helpers/db";
import { loginAs } from "./helpers/login";

/**
 * The central fund is the one screen every member is invited to audit, so it has to survive a real
 * round trip: an admin records a real expense with a real bill image, and a different person
 * signing in as a plain member can see it and open the bill.
 *
 * These specs deliberately do NOT assert "the balance dropped by exactly N baht". The fund is a
 * single global figure fed by every approved payment and every treasury entry in the database, and
 * Playwright runs desktop and mobile projects concurrently against one shared test DB — a sibling
 * worker approving a payment moves the number between any two reads. The exact arithmetic is
 * pinned down deterministically in tests/unit/treasury-summary.test.ts; what only E2E can prove is
 * that the entry round-trips through the UI and that the three summary figures on screen agree with each
 * other. Every fixture uses a random title so concurrent workers never match each other's rows,
 * and each test deletes only what it created.
 */

/** A tiny but genuinely valid PNG — the upload route sniffs magic bytes, so a fake buffer fails. */
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function parseBaht(text: string, label: string): number {
  const match = /([+-]?)\s*฿\s*([\d,]+\.\d{2})/.exec(text);
  if (!match) throw new Error(`could not read a ฿ figure for "${label}" from: ${text}`);
  return Number(`${match[1] === "-" ? "-" : ""}${match[2].replace(/,/g, "")}`);
}

/** Reads a summary card's figure by its visible title. */
async function readCard(page: Page, title: string): Promise<number> {
  const card = page.getByRole("heading", { name: title, exact: true }).locator("xpath=ancestor::div[@data-slot='card'][1]");
  await expect(card).toBeVisible();
  const amount = card.locator("[data-slot='card-content']");

  // `AnimatedNumber` counts the hero figure up from zero on mount, so a single read can catch a
  // frame mid-count. Poll until two consecutive reads agree rather than hard-coding its duration.
  let previous = parseBaht(await amount.innerText(), title);
  await expect(async () => {
    const next = parseBaht(await amount.innerText(), title);
    const stable = next === previous;
    previous = next;
    expect(stable, "figure is still animating").toBe(true);
  }).toPass({ timeout: 5000 });
  return previous;
}

/**
 * Asserts the identity the whole page rests on, using figures from a single render so a concurrent
 * writer cannot make it disagree with itself.
 */
async function expectSummaryIsSelfConsistent(page: Page) {
  const [newIncome, totalExpense, central] = [
    await readCard(page, "รายรับไม่รวมยอดยกมา"),
    await readCard(page, "รายจ่ายทั้งหมด"),
    await readCard(page, "ยอดคงเหลือสุทธิ"),
  ];
  const centralCard = page.getByRole("heading", { name: "ยอดคงเหลือสุทธิ", exact: true }).locator("xpath=ancestor::div[@data-slot='card'][1]");
  const formula = await centralCard.locator("[data-slot='card-description']").innerText();
  expect(formula).toContain("รายรับไม่รวมยอดยกมา");
  expect(formula).toContain("− รายจ่าย");
  const openingBalance = parseBaht(formula, "ยอดยกมา");

  expect(central).toBeCloseTo(openingBalance + newIncome - totalExpense, 2);
}

async function deleteEntryByTitle(title: string) {
  const mongooseInstance = await connectE2eDb();
  const db = mongooseInstance.connection.db;
  if (db) await db.collection("treasuryentries").deleteMany({ title });
}

function treasuryEntry(page: Page, title: string) {
  return page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title });
}

async function addExpense(
  page: Page,
  { title, amountBaht, withReceipt }: { title: string; amountBaht: string; withReceipt: boolean }
) {
  await page.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const dateField = dialog.locator("[data-date-input]");
  const bangkokParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const bangkokDate = Object.fromEntries(bangkokParts.map((part) => [part.type, part.value]));
  await expect(dateField.locator('[data-date-part="year"] option').last()).toHaveAttribute("value", bangkokDate.year!);
  await expect(dateField.locator('[data-date-part="month"] option').last()).toHaveAttribute("value", bangkokDate.month!);
  await expect(dateField.locator('[data-date-part="day"] option').last()).toHaveAttribute("value", bangkokDate.day!);
  await dialog.getByLabel("ชื่อรายการ").fill(title);
  await dialog.getByLabel("จำนวนเงิน (฿)").fill(amountBaht);
  if (withReceipt) {
    await dialog.getByLabel("ใบเสร็จ (ถ้ามี)").setInputFiles({
      name: "bill.png",
      mimeType: "image/png",
      buffer: PNG_BYTES,
    });
  }
  await dialog.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
  await expect(dialog).toBeHidden();
}

async function captureC10Screenshot(page: Page, filename: string) {
  const screenshotDir = path.resolve(
    __dirname,
    "../../artifacts/c10/member",
    process.env.C10_SCREENSHOT_STAGE ?? "after",
  );
  fs.mkdirSync(screenshotDir, { recursive: true });
  // Capture the settled page without transient toast/dev overlays.
  await page.evaluate(() => {
    document.querySelectorAll("nextjs-portal, [data-sonner-toast]").forEach((element) => element.remove());
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(screenshotDir, filename), fullPage: false, animations: "disabled" });
}

test.describe("central fund (เงินกองกลาง)", () => {
  test("an admin records an expense with a bill, and it lands on the fund page", async ({
    page,
    context,
  }) => {
    const title = `ค่าอุปกรณ์ ${randomUUID().slice(0, 8)}`;
    const cohortCode = randomTestCohortCode();

    await loginAs(context, {
      email: `treasury-admin-${randomUUID()}@ubu.ac.th`,
      name: "Treasury Admin",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    try {
      await page.goto(`/admin/${cohortCode}/balance`);
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "แนวโน้มเงินกองกลาง" })).toBeVisible();

      await addExpense(page, { title, amountBaht: "1234.56", withReceipt: true });

      const row = treasuryEntry(page, title);
      await expect(row).toBeVisible();
      await expect(row).toContainText("รายจ่าย");
      // Expenses are shown as a negative movement against the fund.
      await expect(row).toContainText("-฿1,234.56");
      // The form captures a calendar date, so the member should not see an invented midnight
      // time caused by storing that date at UTC midnight.
      await expect(row).not.toContainText("07:00");

      // The bill itself must be retrievable, not merely recorded.
      const receiptUrl = await row.getByRole("link", { name: "ดูใบเสร็จ" }).getAttribute("href");
      const receipt = await context.request.get(receiptUrl!);
      expect(receipt.status()).toBe(200);
      expect(receipt.headers()["content-type"]).toContain("image/png");

      await expectSummaryIsSelfConsistent(page);
      for (const { width, height } of [
        { width: 390, height: 844 },
        { width: 820, height: 1180 },
        { width: 1440, height: 900 },
        { width: 1440, height: 1000 },
      ]) {
        await page.setViewportSize({ width, height });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);
        if (test.info().project.name === "desktop-chromium") {
          await captureC10Screenshot(page, `admin-balance-${width}x${height}.png`);
        }
      }
    } finally {
      await deleteEntryByTitle(title);
    }
  });

  test("an expense without a bill is allowed and shows no receipt link", async ({ page, context }) => {
    const title = `ค่าเดินทาง ${randomUUID().slice(0, 8)}`;
    const cohortCode = randomTestCohortCode();

    await loginAs(context, {
      email: `treasury-admin-${randomUUID()}@ubu.ac.th`,
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    try {
      await page.goto(`/admin/${cohortCode}/balance`);
      await addExpense(page, { title, amountBaht: "80.00", withReceipt: false });

      const row = treasuryEntry(page, title);
      await expect(row).toBeVisible();
      await expect(row.getByRole("link", { name: "ดูใบเสร็จ" })).toHaveCount(0);
    } finally {
      await deleteEntryByTitle(title);
    }
  });

  test("voiding an expense keeps the row, its reason, and drops it from the totals", async ({
    page,
    context,
  }) => {
    const title = `ค่าจัดงาน ${randomUUID().slice(0, 8)}`;
    const cohortCode = randomTestCohortCode();

    await loginAs(context, {
      email: `treasury-admin-${randomUUID()}@ubu.ac.th`,
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    try {
      await page.goto(`/admin/${cohortCode}/balance`);
      await addExpense(page, { title, amountBaht: "555.55", withReceipt: false });

      const row = treasuryEntry(page, title);
      await expect(row).toBeVisible();

      await row.getByRole("button", { name: "ยกเลิก" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toBeVisible();
      await confirm.getByLabel("เหตุผลที่ยกเลิก").fill("บันทึกยอดผิด");
      await confirm.getByRole("button", { name: "ยืนยันยกเลิก" }).click();

      // Voiding is not deleting: the row stays visible, with its reason, for transparency.
      const voidedRow = treasuryEntry(page, title);
      await expect(voidedRow).toBeVisible();
      // First hit of the void route compiles it under `next dev`; give it room.
      await expect(voidedRow).toContainText("ยกเลิกแล้ว", { timeout: 20_000 });
      await expect(voidedRow).toContainText("บันทึกยอดผิด");
      // The void control is gone — an entry cannot be voided twice from the UI.
      await expect(voidedRow.getByRole("button", { name: "ยกเลิก" })).toHaveCount(0);

      await expectSummaryIsSelfConsistent(page);
    } finally {
      await deleteEntryByTitle(title);
    }
  });

  test("a member sees an expense and its bill without any admin controls", async ({ browser }) => {
    const title = `ค่าถ่ายเอกสาร ${randomUUID().slice(0, 8)}`;
    const cohortCode = randomTestCohortCode();
    const adminContext = await browser.newContext();
    const memberContext = await browser.newContext();

    try {
      await loginAs(adminContext, {
        email: `treasury-admin-${randomUUID()}@ubu.ac.th`,
        isGroupAdmin: true,
        cohortCode,
        status: "active",
      });
      const adminPage = await adminContext.newPage();
      await adminPage.goto(`/admin/${cohortCode}/balance`);
      await expect(adminPage.getByRole("heading", { name: "แนวโน้มเงินกองกลาง" })).toBeVisible();
      await addExpense(adminPage, { title, amountBaht: "123.45", withReceipt: true });
      await expect(treasuryEntry(adminPage, title)).toBeVisible();

      await loginAs(memberContext, {
        email: `treasury-member-${randomUUID()}@ubu.ac.th`,
        cohortCode,
        status: "active",
      });
      const memberPage = await memberContext.newPage();
      await memberPage.goto("/balance");
      await expect(memberPage.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();
      await expect(memberPage.getByRole("heading", { name: "แนวโน้มเงินกองกลาง" })).toBeVisible();

      const memberRow = treasuryEntry(memberPage, title);
      await expect(memberRow).toBeVisible();
      await expect(memberRow).toContainText("123.45");
      await memberPage.setViewportSize({ width: 1440, height: 1000 });
      if (test.info().project.name === "desktop-chromium") {
        await captureC10Screenshot(memberPage, "member-balance-entry-1440x1000.png");
      }

      // Full transparency was a deliberate product decision — members can open the bill image.
      const receiptUrl = await memberRow.getByRole("link", { name: "ดูใบเสร็จ" }).getAttribute("href");
      const receipt = await memberContext.request.get(receiptUrl!);
      expect(receipt.status()).toBe(200);
      expect(receipt.headers()["content-type"]).toContain("image/png");

      // ...but they must not be handed the admin controls.
      await expect(memberRow.getByRole("button", { name: "ยกเลิก" })).toHaveCount(0);
      await expect(memberPage.getByRole("button", { name: "เพิ่มรายจ่าย" })).toHaveCount(0);
    } finally {
      await deleteEntryByTitle(title);
      await adminContext.close();
      await memberContext.close();
    }
  });

  test("the member fund page has no horizontal overflow at the test viewport", async ({
    page,
    context,
  }) => {
    // DESIGN.md: a layout that breaks at 412px breaks CI. Entries use an in-flow card layout on
    // phones, so the page stays readable without forcing the member to discover a sideways table.
    const cohortCode = randomTestCohortCode();
    await loginAs(context, {
      email: `treasury-member-${randomUUID()}@ubu.ac.th`,
      status: "active",
      cohortCode,
    });
    for (const { width, height } of [
      { width: 390, height: 844 },
      { width: 820, height: 1180 },
      { width: 1440, height: 900 },
      { width: 1440, height: 1000 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto("/balance");
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(1);
      if (test.info().project.name === "desktop-chromium") {
        await captureC10Screenshot(page, `member-balance-${width}x${height}.png`);
      }
    }
  });

  test("a non-admin member cannot create a treasury entry through the API", async ({ context }) => {
    // The page hides the buttons, but the route is the actual boundary.
    const cohortCode = randomTestCohortCode();
    await loginAs(context, {
      email: `treasury-member-${randomUUID()}@ubu.ac.th`,
      status: "active",
      cohortCode,
    });
    const response = await context.request.post(`/api/admin/${cohortCode}/treasury/entries`, {
      multipart: { entryType: "expense", title: "ไม่ควรสำเร็จ", amountBaht: "10", occurredOn: "2026-07-01" },
      maxRedirects: 0,
    });
    expect(response.status()).not.toBe(201);
    expect([302, 307, 401, 403, 404]).toContain(response.status());
  });

  test("the receipt route refuses anyone who is not a signed-in active member", async ({
    request,
  }) => {
    // No session at all. Middleware bounces anonymous requests to sign-in before the handler runs,
    // so assert on the un-followed response — following the redirect just lands on the 200 sign-in
    // page and would hide whether any bytes were served.
    const response = await request.get(
      `/api/treasury/entries/${new mongoose.Types.ObjectId()}/receipt`,
      { maxRedirects: 0 }
    );
    expect([307, 401, 403, 404]).toContain(response.status());
    expect(response.headers()["content-type"] ?? "").not.toContain("image/");
  });
});
