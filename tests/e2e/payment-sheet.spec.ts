import { expect, test, type Page } from "@playwright/test";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import jsQR from "jsqr";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CohortGroupModel, CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { generatePromptPayPayload } from "@/lib/qr/promptpay";
import { createActiveLinkedMember, deleteMockUser, setUserBalance } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.join(__dirname, "..", "..", "src", "app", "icon.png");

/** A member with `count` open payments in a cohort of their own, signed in. */
async function memberWithOpenPayments(page: Page, count: number) {
  const cohort = await createRandomTestCohort();
  const studentId = randomTestStudentId(cohort.cohortCode);
  const email = `e2e-payment-sheet-${randomUUID()}@ubu.ac.th`;
  await connectE2eDb();
  await CohortGroupModel.updateOne({ _id: cohort.groupId }, {
    $set: {
      "settings.promptPayEnabled": true,
      "settings.promptPayId": "0812345678",
      "settings.promptPayRecipientName": "สมชาย ใจดี",
    },
  });
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Sheet Member" });
  await createActiveLinkedMember({ email, name: "E2E Sheet Member", studentRecordId });
  const member = await UserModel.findOne({ email }).lean();
  const groupId = new mongoose.Types.ObjectId(cohort.groupId);

  const payments: { id: string; title: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const title = `E2E sheet ${index + 1} ${randomUUID().slice(0, 8)}`;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title,
      amountPerMemberSatang: 12_500,
      dueDate: new Date(Date.now() + (index + 1) * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{ userId: member!._id, studentRecordId, studentId, name: "E2E Sheet Member" }],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member!._id,
      studentRecordId,
      originalAmountSatang: 12_500,
      netAmountDueSatang: 12_500,
      status: "unpaid",
    });
    payments.push({ id: String(payment._id), title });
  }

  await loginAs(page.context(), { email, name: "E2E Sheet Member", status: "active", studentRecordId, cohortCode: cohort.cohortCode });

  async function cleanup() {
    await connectE2eDb();
    await SlipSubmissionModel.deleteMany({ groupId });
    await PaymentModel.deleteMany({ groupId });
    await CollectionModel.deleteMany({ groupId });
    await deleteMockUser(email);
    await deleteStudentRecord(studentId);
    await CohortGroupModel.deleteOne({ _id: groupId });
  }

  return { email, payments, groupId, cleanup };
}

const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test("a payment opens as a sheet over the list, and Escape returns to it", async ({ page }) => {
  const { payments, cleanup } = await memberWithOpenPayments(page, 2);
  try {
    await page.goto("/dashboard");
    await expect(page.getByText(/1 สลิปใช้ชำระได้ 1 รายการ/)).toBeVisible();
    await noHorizontalScroll(page);

    const card = page.getByRole("link").filter({ hasText: payments[0].title });
    await card.click();
    const sheet = page.getByRole("dialog", { name: payments[0].title });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/payments/${payments[0].id}$`));
    await expect(sheet.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" })).toBeVisible();
    await expect(sheet.getByText("081-234-5678", { exact: true })).toBeVisible();
    await noHorizontalScroll(page);

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(sheet).toBeHidden();
    await expect(card).toBeFocused();
  } finally {
    await cleanup();
  }
});

test("a direct link renders the full page, without the one-slip warning for a single item", async ({ page }) => {
  const { email, payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.goto(`/payments/${payments[0].id}`);
    await expect(page.getByRole("heading", { name: payments[0].title, level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(/หนึ่งสลิปใช้ชำระได้รายการเดียว/)).toHaveCount(0);

    await page.goto("/dashboard");
    await expect(page.getByText(/1 สลิปใช้ชำระได้ 1 รายการ/)).toHaveCount(0);
    await expect(page.getByText("เครดิตส่วนตัวสำหรับลดรายการถัดไป")).toHaveCount(0);
    await setUserBalance(email, 5_000);
    await page.reload();
    await expect(page.getByText("เครดิตส่วนตัวสำหรับลดรายการถัดไป")).toBeVisible();
  } finally {
    await cleanup();
  }
});

test("attaching a slip folds the QR on phones, and submitting returns to the list", async ({ page }) => {
  test.setTimeout(90_000);
  const { payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await page.getByRole("link").filter({ hasText: payments[0].title }).click();
    const sheet = page.getByRole("dialog", { name: payments[0].title });
    const qr = sheet.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" });
    await expect(qr).toBeVisible();
    await expect(sheet.getByLabel("ยอดที่จ่ายจริง (฿)")).toHaveCount(0);

    await sheet.locator("#slip-file").setInputFiles(SLIP_FIXTURE);
    await expect(qr).toBeHidden();
    await sheet.getByRole("button", { name: /ดู QR อีกครั้ง/ }).click();
    await expect(qr).toBeVisible();

    await sheet.getByRole("button", { name: /ใช้ยอดค้าง/ }).click({ timeout: 45_000 });
    await sheet.getByRole("button", { name: /^ส่งสลิป/ }).click();

    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
    await expect(sheet).toBeHidden();
    await expect(
      page.locator('section[aria-labelledby="pending-review-heading"]').getByRole("link").filter({ hasText: payments[0].title })
    ).toBeVisible();
    await expect(page.locator('section[aria-labelledby="actionable-payments-heading"]')).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

const decodeQr = async (png: Buffer) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? null;
};

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const setUserAgent = (page: Page, userAgent: string) =>
  page.evaluate((value) => { Object.defineProperty(navigator, "userAgent", { configurable: true, value }); }, userAgent);

test("the QR saves with one tap: download, share sheet on iPhone, the phone's browser from LINE", async ({ page }) => {
  const { payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.goto(`/payments/${payments[0].id}`);
    const save = page.getByRole("button", { name: "บันทึก QR PromptPay" });
    const help = page.getByRole("dialog", { name: "กดค้างที่รูปเพื่อบันทึก" });

    // Desktop and Android browsers: straight to a file, no share sheet in between.
    let download = page.waitForEvent("download");
    await save.click();
    expect((await download).suggestedFilename()).toBe("promptpay-qr.png");
    await expect(help).toHaveCount(0);

    await setUserAgent(page, `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`);
    await page.evaluate(() => {
      const shared: string[] = [];
      Object.assign(window, { sharedFiles: shared });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: ShareData) => { shared.push(...(data.files ?? []).map((file) => `${file.name} ${file.type}`)); },
      });
    });
    await save.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { sharedFiles: string[] }).sharedFiles))
      .toEqual(["promptpay-qr.png image/png"]);

    await setUserAgent(page, "Mozilla/5.0 (Linux; Android 13; wv) Chrome/158.0.0.0 Mobile Safari/537.36 Line/26.19.2/IAB");
    download = page.waitForEvent("download");
    await save.click();
    expect(new URL((await download).url()).searchParams.get("openExternalBrowser")).toBe("1");
    // Long-press needs a real image URL, never an inline data: one.
    await expect(help.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" })).toHaveAttribute("src", /^\/api\/qr\//);
  } finally {
    await cleanup();
  }
});

test("the QR link works without a session, and stops working once altered or paid", async ({ page, playwright, baseURL }) => {
  const { payments, cleanup } = await memberWithOpenPayments(page, 2);
  const anonymous = await playwright.request.newContext({ baseURL });
  try {
    await page.goto(`/payments/${payments[0].id}`);
    const path = (await page.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" }).getAttribute("src"))!;

    const image = await anonymous.get(path);
    expect(image.headers()["content-type"]).toBe("image/png");
    expect(image.headers()["content-disposition"]).toContain("inline");
    expect(await decodeQr(await image.body())).toBe(generatePromptPayPayload("0812345678", 12_500));
    expect((await anonymous.get(`${path}&dl=1`)).headers()["content-disposition"]).toContain("attachment");

    expect((await anonymous.get(path.replace(payments[0].id, payments[1].id))).status()).toBe(404);
    expect((await anonymous.get(path.split("?")[0])).status()).toBe(404);
    await PaymentModel.updateOne({ _id: payments[0].id }, { $set: { status: "paid" } });
    expect((await anonymous.get(path)).status()).toBe(404);
  } finally {
    await anonymous.dispose();
    await cleanup();
  }
});

for (const change of ["amount", "recipient"] as const) {
  test(`an open bill whose ${change} is edited stops its QR until reloaded`, async ({ page }) => {
    const { payments, groupId, cleanup } = await memberWithOpenPayments(page, 1);
    const downloads: string[] = [];
    page.on("download", (download) => downloads.push(download.url()));
    try {
      await page.goto("/dashboard");
      await page.getByRole("link").filter({ hasText: payments[0].title }).click();
      const sheet = page.getByRole("dialog", { name: payments[0].title });
      const qr = sheet.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" });
      const save = sheet.getByRole("button", { name: "บันทึก QR PromptPay" });
      const oldPath = (await qr.getAttribute("src"))!;
      expect((await page.request.get(oldPath)).status()).toBe(200);

      if (change === "amount") {
        await PaymentModel.updateOne({ _id: payments[0].id }, { $set: { originalAmountSatang: 20_000, netAmountDueSatang: 20_000 } });
      } else {
        await CohortGroupModel.updateOne({ _id: groupId }, { $set: { "settings.promptPayId": "0899999999", "settings.promptPayRecipientName": "ผู้รับใหม่" } });
      }

      // An already-opened link refuses too, rather than handing out either version silently.
      const refused = await page.request.get(`${oldPath}&dl=1`);
      expect(refused.status()).toBe(409);
      expect(refused.headers()["content-disposition"]).toBeUndefined();

      await save.click();
      await expect(sheet.getByText(/ข้อมูลรายการนี้เปลี่ยนแล้ว/)).toBeVisible();
      await expect(qr).toHaveCount(0);
      await expect(save).toHaveCount(0);
      expect(downloads).toEqual([]);

      await sheet.getByRole("button", { name: "โหลดข้อมูลใหม่" }).click();
      await expect(qr).toBeVisible();
      const [shownAmount, shownId, payload] = change === "amount"
        ? ["200.00", "081-234-5678", generatePromptPayPayload("0812345678", 20_000)]
        : ["125.00", "089-999-9999", generatePromptPayPayload("0899999999", 12_500)];
      await expect(sheet.getByRole("group", { name: "ข้อมูลการโอน" })).toContainText(shownAmount);
      await expect(sheet.getByText(shownId, { exact: true })).toBeVisible();

      const displayed = await page.request.get((await qr.getAttribute("src"))!);
      expect(await decodeQr(await displayed.body())).toBe(payload);
      const download = page.waitForEvent("download");
      await save.click();
      expect(await decodeQr(await readFile(await (await download).path()))).toBe(payload);
    } finally {
      await cleanup();
    }
  });
}

test("a bill edited while the phone was away is flagged on return, before anything is tapped", async ({ page }) => {
  const { payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.goto(`/payments/${payments[0].id}`);
    await expect(page.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await PaymentModel.updateOne({ _id: payments[0].id }, { $set: { netAmountDueSatang: 20_000 } });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText(/ข้อมูลรายการนี้เปลี่ยนแล้ว/)).toBeVisible();
  } finally {
    await cleanup();
  }
});

/** A synthetic slip image whose only readable amount is `amount`. */
const slipImage = (amount: string) =>
  sharp(Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect width="900" height="300" fill="white"/>` +
    `<text x="40" y="180" font-size="90" font-family="Arial, sans-serif">Amount ${amount} THB</text></svg>`,
  )).png().toBuffer();

test("switching to a second slip drops the amount read from the first", async ({ page }) => {
  test.setTimeout(120_000);
  const { payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.goto(`/payments/${payments[0].id}`);
    const input = page.locator("#slip-file");
    const amount = page.getByLabel("ยอดที่จ่ายจริง (฿)");

    await input.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: await slipImage("99.00") });
    await page.getByRole("button", { name: /ใช้ยอดจากสลิป/ }).click({ timeout: 60_000 });
    await expect(amount).toHaveValue("99");

    await input.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: await slipImage("77.00") });
    await expect(page.getByRole("button", { name: /ใช้ยอดจากสลิป.*77\.00/ })).toBeVisible({ timeout: 60_000 });
    await expect(amount).toHaveValue("");
  } finally {
    await cleanup();
  }
});

test("closing the sheet right after a successful submit leaves you on the list", async ({ page }) => {
  test.setTimeout(90_000);
  const { payments, cleanup } = await memberWithOpenPayments(page, 1);
  try {
    await page.goto("/dashboard");
    await page.getByRole("link").filter({ hasText: payments[0].title }).click();
    const sheet = page.getByRole("dialog", { name: payments[0].title });
    await sheet.locator("#slip-file").setInputFiles(SLIP_FIXTURE);
    await sheet.getByRole("button", { name: /ใช้ยอดค้าง/ }).click({ timeout: 45_000 });
    await sheet.getByRole("button", { name: /^ส่งสลิป/ }).click();
    await expect(page.getByText("ส่งสลิปแล้ว รอแอดมินตรวจสอบ", { exact: true }).first()).toBeVisible({ timeout: 20_000 });

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.waitForTimeout(1500); // past the form's 900 ms hold; a second back() would leave the page
    await expect(page).toHaveURL(/\/dashboard$/);
  } finally {
    await cleanup();
  }
});
