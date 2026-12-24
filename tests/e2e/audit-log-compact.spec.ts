import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel } from "@/lib/db/models";
import { ensureTestCohort } from "./helpers/db";
import { loginAs } from "./helpers/login";

test("compact Audit Log retains quick date, clear and rapid search/chip interactions", async ({ context, page }) => {
  test.setTimeout(100_000);
  const cohort = "69";
  const preview = process.env.AUDIT_PREVIEW_DIR;
  const email = preview ? "audit-demo@ubu.ac.th" : `audit-compact-${test.info().project.name}@ubu.ac.th`;
  const entityId = `compact-${test.info().project.name}`;
  const groupId = new mongoose.Types.ObjectId(await ensureTestCohort(cohort));
  const userId = new mongoose.Types.ObjectId(await loginAs(context, { email, name: "ผู้ดูแลระบบตัวอย่าง", status: "active", isSuperAdmin: true, groupId: String(groupId) }));
  await AuditLogModel.deleteMany({ actorUserId: userId });
  await AuditLogModel.insertMany([
    { actorUserId: userId, actorEmail: email, groupId, category: "payment", action: "approved", entityType: "Payment", entityId, metadata: { amountSatang: 35000 } },
    { actorUserId: userId, actorEmail: email, groupId, category: "collection", action: "updated", entityType: "Collection", entityId: entityId + "-collection", metadata: { description: "แก้ไขรายการเก็บเงิน" } },
    { actorUserId: userId, actorEmail: email, groupId: null, category: "settings", action: "updated", entityType: "AppSettings", entityId: entityId + "-settings" },
  ]);

  await page.goto("/admin/system/logs", { waitUntil: "domcontentloaded", timeout: 90000 });
  const region = page.getByRole("region", { name: "ตัวกรองกิจกรรม" });
  const search = region.getByRole("textbox", { name: "ค้นหากิจกรรม" });
  const finance = region.getByRole("button", { name: "กรองตามหมวดหมู่: การเงิน" });
  const clear = region.getByRole("button", { name: "ล้างตัวกรอง" });
  const date = region.getByRole("button", { name: /^ช่วงวันที่/ });
  const narrow = test.info().project.name === "mobile-chromium";
  const resultRows = page.getByRole(narrow ? "listitem" : "row").filter({ hasText: email });

  await expect(resultRows).toHaveCount(3, { timeout: 30000 });
  const panelHeight = await region.evaluate((e) => Math.round(e.getBoundingClientRect().height));
  if (preview && !narrow) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    console.log("AUDIT_TOOLBAR_PX", panelHeight);
    await page.screenshot({ path: `${preview}/Audit-Log-B-Desktop.png`, animations: "disabled" });
  }
  await expect(clear).toHaveCount(0);
  await expect(date).toHaveAttribute("aria-expanded", "false");
  await expect(region.getByRole("button", { name: /^กรองตามหมวดหมู่:/ })).toHaveCount(6);

  await date.click();
  const popover = page.getByRole("dialog", { name: "ช่วงวันที่ (เวลาไทย)" });
  const week = popover.getByRole("button", { name: "7 วันล่าสุด" });
  await week.click();
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await expect(date).toHaveAccessibleName(/7 วันล่าสุด/);
  await expect(page).toHaveURL(/from=.*to=/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);

  const from = popover.getByLabel("ตั้งแต่วันที่");
  const to = popover.getByLabel("ถึงวันที่");
  const originalFrom = await from.inputValue();
  const originalTo = await to.inputValue();
  await from.fill("2099-01-01");
  await expect(week).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("alert").getByText("วันเริ่มต้องมาก่อนหรือเป็นวันเดียวกับวันสิ้นสุด")).toBeVisible();
  await from.fill(originalFrom);
  await to.fill("");
  await expect(popover.getByText("ถ้าระบุเฉพาะวันเริ่ม ระบบจะแสดงสูงสุด 366 วัน รวมวันเริ่ม")).toBeVisible();
  await to.fill(originalTo);
  const buddhistYear = Number(originalTo.slice(0, 4)) + 543;
  await expect(popover.getByText(new RegExp(`วันที่ที่เลือก.*${buddhistYear}`))).toBeVisible();
  await expect(to).toHaveValue(originalTo);
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  await expect(date).toBeFocused();

  await region.getByRole("combobox", { name: "กรองตามรุ่น" }).selectOption(cohort);
  // Combine the keystroke and click in one browser task, so the assertion really
  // exercises the old sub-300ms regression even on slow CI.
  const inputAndClick = async (value: string, target: "finance" | "clear") => {
    await region.evaluate((node, { value, target }) => {
      const field = node.querySelector<HTMLInputElement>('input[aria-label="ค้นหากิจกรรม"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
      const action = [...node.querySelectorAll("button")].find((button) => target === "finance"
        ? button.getAttribute("aria-label") === "กรองตามหมวดหมู่: การเงิน" : button.textContent?.trim() === "ล้างตัวกรอง");
      action!.click();
    }, { value, target });
  };
  await inputAndClick(entityId, "finance");
  await expect(page).toHaveURL(/groups=finance/);
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(entityId);
  await expect(finance).toHaveAttribute("aria-pressed", "true");
  await expect(resultRows).toHaveCount(1);

  if (preview && !narrow) {
    await page.screenshot({ path: `${preview}/Audit-Log-B-Desktop-Filtered.png`, animations: "disabled" });
    await date.click();
    await expect(popover).toBeVisible();
    await page.screenshot({ path: `${preview}/Audit-Log-B-Desktop-Date-Picker.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
  }

  await inputAndClick("incoming-search-to-cancel", "clear");
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await expect(resultRows).toHaveCount(3);
  await expect(search).toHaveValue("");
  await expect(clear).toHaveCount(0);
  await expect(finance).toHaveAttribute("aria-pressed", "false");
  // A quiet interval longer than the search debounce must not resurrect filters.
  await expect.poll(async () => {
    await page.waitForTimeout(400);
    return new URL(page.url()).search;
  }).toBe("");
});


test("quick date presets toggle without clearing other audit filters", async ({ context, page }) => {
  test.setTimeout(100_000);
  const cohort = "69";
  const email = `audit-date-toggle-${test.info().project.name}@ubu.ac.th`;
  const entityId = `date-toggle-${test.info().project.name}`;
  const groupId = new mongoose.Types.ObjectId(await ensureTestCohort(cohort));
  const userId = new mongoose.Types.ObjectId(await loginAs(context, {
    email, name: "ผู้ดูแลระบบตัวอย่าง", status: "active", isSuperAdmin: true, groupId: String(groupId),
  }));
  await AuditLogModel.deleteMany({ actorUserId: userId });
  await AuditLogModel.create({
    actorUserId: userId, actorEmail: email, groupId, category: "payment", action: "approved",
    entityType: "Payment", entityId, metadata: { amountSatang: 35000 },
  });

  const params = new URLSearchParams({ q: entityId, cohort, groups: "finance" });
  await page.goto(`/admin/system/logs?${params}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const region = page.getByRole("region", { name: "ตัวกรองกิจกรรม" });
  const search = region.getByRole("textbox", { name: "ค้นหากิจกรรม" });
  const finance = region.getByRole("button", { name: "กรองตามหมวดหมู่: การเงิน" });
  const date = region.getByRole("button", { name: /^ช่วงวันที่/ });
  const narrow = test.info().project.name === "mobile-chromium";
  const resultRows = page.getByRole(narrow ? "listitem" : "row").filter({ hasText: email });
  await expect(resultRows).toHaveCount(1, { timeout: 30000 });
  await date.click();
  const popover = page.getByRole("dialog", { name: "ช่วงวันที่ (เวลาไทย)" });
  const from = popover.getByLabel("ตั้งแต่วันที่");
  const to = popover.getByLabel("ถึงวันที่");
  const today = popover.getByRole("button", { name: "วันนี้", exact: true });
  const week = popover.getByRole("button", { name: "7 วันล่าสุด", exact: true });
  const month = popover.getByRole("button", { name: "30 วันล่าสุด", exact: true });

  for (const preset of [today, week, month]) {
    await expect(preset).toHaveAttribute("aria-pressed", "false");
    await preset.click();
    await expect(preset).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/from=.*to=/);
    await preset.click();
    await expect(preset).toHaveAttribute("aria-pressed", "false");
    await expect(from).toHaveValue("");
    await expect(to).toHaveValue("");
    await expect(date).toHaveAccessibleName("ช่วงวันที่");
    await expect.poll(() => {
      const current = new URL(page.url()).searchParams;
      return [current.has("from"), current.has("to"), current.get("q"), current.get("cohort"), current.get("groups")];
    }).toEqual([false, false, entityId, cohort, "finance"]);
    await expect(finance).toHaveAttribute("aria-pressed", "true");
    await expect(search).toHaveValue(entityId);
    await expect(resultRows).toHaveCount(1);
  }

  // Selecting another preset replaces the range instead of clearing it.
  await today.click();
  await month.click();
  await expect(today).toHaveAttribute("aria-pressed", "false");
  await expect(month).toHaveAttribute("aria-pressed", "true");
  await expect(date).toHaveAccessibleName(/30 วันล่าสุด/);
  await expect(page).toHaveURL(/from=.*to=/);
  await month.click();
  await expect(date).toHaveAccessibleName("ช่วงวันที่");
});
