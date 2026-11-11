import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { CohortGroupModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("system batch controls", () => {
  test("selects every active cohort and clears the selection", async ({ page, context }) => {
    const adminEmail = `qa-batch-selection-${randomUUID()}@ubu.ac.th`;
    const firstCohort = await createRandomTestCohort();
    const secondCohort = await createRandomTestCohort();

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "QA Batch Selection Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/batches/new");

      const checkboxes = page.getByRole("checkbox");
      const firstCheckbox = page.getByRole("checkbox", { name: new RegExp(`รุ่น ${firstCohort.cohortCode}`) });
      const secondCheckbox = page.getByRole("checkbox", { name: new RegExp(`รุ่น ${secondCohort.cohortCode}`) });
      const selectedSummary = page.locator("dt").filter({ hasText: "รุ่นที่เลือก" }).locator("xpath=following-sibling::dd[1]");
      const previewButton = page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน", exact: true });

      await expect(firstCheckbox).not.toBeChecked();
      await expect(secondCheckbox).not.toBeChecked();
      await expect(selectedSummary).toHaveText("0 รุ่น");
      await expect(previewButton).toBeDisabled();

      await page.getByRole("button", { name: "เลือกทุกรุ่น", exact: true }).click();
      const selectedCount = await checkboxes.count();
      await expect(firstCheckbox).toBeChecked();
      await expect(secondCheckbox).toBeChecked();
      await expect(selectedSummary).toHaveText(`${selectedCount} รุ่น`);
      await expect(previewButton).toBeEnabled();

      await page.getByRole("button", { name: "ล้างการเลือก", exact: true }).click();
      await expect(firstCheckbox).not.toBeChecked();
      await expect(secondCheckbox).not.toBeChecked();
      await expect(selectedSummary).toHaveText("0 รุ่น");
      await expect(previewButton).toBeDisabled();
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("previews each selected cohort's email in its own tab", async ({ page, context }) => {
    const token = randomUUID();
    const adminEmail = `qa-batch-preview-${token}@ubu.ac.th`;
    const firstMemberEmail = `qa-batch-member-a-${token}@ubu.ac.th`;
    const secondMemberEmail = `qa-batch-member-b-${token}@ubu.ac.th`;
    const firstCohort = await createRandomTestCohort();
    const secondCohort = await createRandomTestCohort();
    const firstStudentId = randomTestStudentId(firstCohort.cohortCode);
    const secondStudentId = randomTestStudentId(secondCohort.cohortCode);
    const firstRecordId = await createAvailableStudentRecord({
      studentId: firstStudentId,
      fullName: "สมาชิกทดสอบรุ่นแรก",
      rosterEmail: firstMemberEmail,
    });
    const secondRecordId = await createAvailableStudentRecord({
      studentId: secondStudentId,
      fullName: "สมาชิกทดสอบรุ่นสอง",
      rosterEmail: secondMemberEmail,
    });

    await createActiveLinkedMember({ email: firstMemberEmail, name: "สมาชิกทดสอบรุ่นแรก", studentRecordId: firstRecordId });
    await createActiveLinkedMember({ email: secondMemberEmail, name: "สมาชิกทดสอบรุ่นสอง", studentRecordId: secondRecordId });

    await connectE2eDb();
    const originalCohorts = await CohortGroupModel.find({
      _id: { $in: [firstCohort.groupId, secondCohort.groupId] },
    }).select("_id settings.emailTemplateSubject settings.emailTemplateBody").lean();
    await CohortGroupModel.updateOne(
      { _id: firstCohort.groupId },
      {
        $set: {
          "settings.emailTemplateSubject": `QA รุ่น ${firstCohort.cohortCode} {collectionTitle}`,
          "settings.emailTemplateBody": `เนื้อหาตัวอย่างรุ่น ${firstCohort.cohortCode}`,
        },
      },
    );
    await CohortGroupModel.updateOne(
      { _id: secondCohort.groupId },
      {
        $set: {
          "settings.emailTemplateSubject": `QA รุ่น ${secondCohort.cohortCode} {collectionTitle}`,
          "settings.emailTemplateBody": `เนื้อหาตัวอย่างรุ่น ${secondCohort.cohortCode}`,
        },
      },
    );

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "QA Batch Preview Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/batches/new");
      await page.getByLabel("หัวข้อรายการ").fill(`QA preview ${token}`);
      await page.getByLabel("เหตุผล").fill("ตรวจสอบตัวอย่างอีเมลแยกตามรุ่น");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("125.50");
      await page.getByRole("checkbox", { name: new RegExp(`รุ่น ${firstCohort.cohortCode}`) }).check();
      await page.getByRole("checkbox", { name: new RegExp(`รุ่น ${secondCohort.cohortCode}`) }).check();

      await page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน", exact: true }).click();
      const previewPanel = page.getByRole("region", { name: "ตรวจสอบก่อนยืนยัน", exact: true });
      await expect(previewPanel).toBeVisible();

      const emailPreview = page.locator('[aria-labelledby="batch-email-preview-title"]');
      const tabs = emailPreview.getByRole("tab");
      await expect(tabs).toHaveCount(2);

      const firstTab = emailPreview.getByRole("tab", { name: new RegExp(firstCohort.cohortCode) });
      const secondTab = emailPreview.getByRole("tab", { name: new RegExp(secondCohort.cohortCode) });
      const firstPanel = emailPreview.getByLabel(`เนื้อหาตัวอย่างอีเมล รุ่น ${firstCohort.cohortCode}`);
      const secondPanel = emailPreview.getByLabel(`เนื้อหาตัวอย่างอีเมล รุ่น ${secondCohort.cohortCode}`);
      // The preview service orders selected cohorts by cohort code. The fixture
      // creation order is intentionally random, so the first tab is not
      // necessarily the cohort created by the first createRandomTestCohort call.
      const initialCohort = [firstCohort, secondCohort].sort((left, right) => left.cohortCode.localeCompare(right.cohortCode))[0];
      const initialTab = emailPreview.getByRole("tab", { name: new RegExp(initialCohort.cohortCode) });
      const initialPanel = emailPreview.getByLabel(`เนื้อหาตัวอย่างอีเมล รุ่น ${initialCohort.cohortCode}`);

      await expect(initialTab).toHaveAttribute("aria-selected", "true");
      await expect(initialPanel).toBeVisible();

      await firstTab.click();
      await expect(firstTab).toHaveAttribute("aria-selected", "true");
      await expect(firstPanel).toBeVisible();
      await expect(firstPanel).toContainText(`QA รุ่น ${firstCohort.cohortCode} QA preview ${token}`);
      await expect(firstPanel).toContainText(`เนื้อหาตัวอย่างรุ่น ${firstCohort.cohortCode}`);

      await secondTab.click();
      await expect(secondTab).toHaveAttribute("aria-selected", "true");
      await expect(secondPanel).toBeVisible();
      await expect(secondPanel).toContainText(`QA รุ่น ${secondCohort.cohortCode} QA preview ${token}`);
      await expect(secondPanel).toContainText(`เนื้อหาตัวอย่างรุ่น ${secondCohort.cohortCode}`);
      await expect(firstPanel).toBeHidden();
    } finally {
      await deleteMockUser(firstMemberEmail);
      await deleteMockUser(secondMemberEmail);
      for (const cohort of originalCohorts) {
        await CohortGroupModel.updateOne(
          { _id: cohort._id },
          {
            $set: {
              "settings.emailTemplateSubject": cohort.settings?.emailTemplateSubject,
              "settings.emailTemplateBody": cohort.settings?.emailTemplateBody,
            },
          },
        );
      }
      await deleteMockUser(adminEmail);
    }
  });
});
