import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";
import {
  AuditLogModel,
  BillingCycleModel,
  CollectionBatchModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
} from "@/lib/db/models";
import {
  connectE2eDb,
  ensureTestCohort,
} from "./helpers/db";
import { deleteBillingCycle, deleteCollectionsByTitle, deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

const HOSTILE_ORIGIN = "https://attacker.invalid";
const CROSS_SITE_HEADERS = {
  origin: HOSTILE_ORIGIN,
  "sec-fetch-site": "cross-site",
};
const CROSS_SITE_ERROR = "คำขอนี้ไม่ได้มาจากหน้าเว็บของระบบ";

async function seededCohort() {
  return { cohortCode: "65", groupId: await ensureTestCohort("65") };
}

async function expectCrossSiteDenied(response: APIResponse) {
  expect(response.status()).toBe(403);
  expect(await response.json()).toEqual({ error: CROSS_SITE_ERROR });
}

async function countAudits(actorUserId: string): Promise<number> {
  await connectE2eDb();
  return AuditLogModel.countDocuments({ actorUserId });
}

test.describe("QA: same-origin guard on exported-const mutation routes", () => {
  test.describe.configure({ mode: "serial" });

  test("rejects a hostile Origin before creating a cohort billing cycle", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const email = `e2e-qa-csrf-cycle-${token}@ubu.ac.th`;
    const cycleName = `E2E hostile billing cycle ${token}`;
    const cohort = await seededCohort();
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email,
        name: "E2E hostile-origin admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await connectE2eDb();
      const beforeCycleCount = await BillingCycleModel.countDocuments({ groupId: cohort.groupId, name: cycleName });
      const beforeAuditCount = await countAudits(adminId);

      const response = await context.request.post(`/api/admin/${cohort.cohortCode}/billing-cycles`, {
        headers: CROSS_SITE_HEADERS,
        form: {
          name: cycleName,
          collectionTitleTemplate: `E2E hostile ${token}`,
          amountBaht: "125.50",
          intervalDays: "30",
          dueInDays: "7",
          startDate: "2030-01-01",
        },
        maxRedirects: 0,
      });
      await expectCrossSiteDenied(response);

      expect(await BillingCycleModel.countDocuments({ groupId: cohort.groupId, name: cycleName })).toBe(beforeCycleCount);
      expect(await countAudits(adminId)).toBe(beforeAuditCount);
    } finally {
      await deleteBillingCycle(cycleName);
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(email);
    }
  });

  test("rejects a hostile Origin before running due billing cycles", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const email = `e2e-qa-csrf-run-due-${token}@ubu.ac.th`;
    const cohort = await seededCohort();
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email,
        name: "E2E hostile-origin run-due admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await connectE2eDb();
      const beforeCollectionCount = await CollectionModel.countDocuments({ groupId: cohort.groupId });
      const beforeAuditCount = await countAudits(adminId);

      const response = await context.request.post(`/api/admin/${cohort.cohortCode}/billing-cycles/run-due`, {
        headers: CROSS_SITE_HEADERS,
        maxRedirects: 0,
      });
      await expectCrossSiteDenied(response);

      expect(await CollectionModel.countDocuments({ groupId: cohort.groupId })).toBe(beforeCollectionCount);
      expect(await countAudits(adminId)).toBe(beforeAuditCount);
    } finally {
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(email);
    }
  });

  test("rejects a hostile Origin before creating an urgent collection", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const email = `e2e-qa-csrf-urgent-${token}@ubu.ac.th`;
    const title = `E2E hostile urgent collection ${token}`;
    const cohort = await seededCohort();
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email,
        name: "E2E hostile-origin urgent admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await connectE2eDb();
      const beforeCollectionCount = await CollectionModel.countDocuments({ groupId: cohort.groupId, title });
      const beforePaymentCount = await PaymentModel.countDocuments({ groupId: cohort.groupId });
      const beforeNotificationCount = await NotificationJobModel.countDocuments({ groupId: cohort.groupId });
      const beforeAuditCount = await countAudits(adminId);

      const response = await context.request.post(`/api/admin/${cohort.cohortCode}/collections/urgent`, {
        headers: CROSS_SITE_HEADERS,
        data: {},
      });
      await expectCrossSiteDenied(response);

      expect(await CollectionModel.countDocuments({ groupId: cohort.groupId, title })).toBe(beforeCollectionCount);
      expect(await PaymentModel.countDocuments({ groupId: cohort.groupId })).toBe(beforePaymentCount);
      expect(await NotificationJobModel.countDocuments({ groupId: cohort.groupId })).toBe(beforeNotificationCount);
      expect(await countAudits(adminId)).toBe(beforeAuditCount);
    } finally {
      await deleteCollectionsByTitle(title);
      await NotificationJobModel.deleteMany({ groupId: cohort.groupId, "templateData.collectionTitle": title });
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(email);
    }
  });

  test("rejects a hostile Origin before previewing a system batch", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const email = `e2e-qa-csrf-batch-preview-${token}@ubu.ac.th`;
    const cohort = await seededCohort();
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email,
        name: "E2E hostile-origin batch preview admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      const beforeAuditCount = await countAudits(adminId);
      const response = await context.request.post("/api/admin/system/batches/preview", {
        headers: CROSS_SITE_HEADERS,
        data: {},
      });
      await expectCrossSiteDenied(response);
      expect(await countAudits(adminId)).toBe(beforeAuditCount);
    } finally {
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(email);
    }
  });

  test("rejects a hostile Origin before creating a system batch", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const email = `e2e-qa-csrf-batch-${token}@ubu.ac.th`;
    const cohort = await seededCohort();
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email,
        name: "E2E hostile-origin batch admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await connectE2eDb();
      const beforeBatchCount = await CollectionBatchModel.countDocuments({ createdBy: adminId });
      const beforeCollectionCount = await CollectionModel.countDocuments({ createdBy: adminId });
      const beforeAuditCount = await countAudits(adminId);

      const response = await context.request.post("/api/admin/system/batches", {
        headers: CROSS_SITE_HEADERS,
        data: {},
      });
      await expectCrossSiteDenied(response);

      expect(await CollectionBatchModel.countDocuments({ createdBy: adminId })).toBe(beforeBatchCount);
      expect(await CollectionModel.countDocuments({ createdBy: adminId })).toBe(beforeCollectionCount);
      expect(await countAudits(adminId)).toBe(beforeAuditCount);
    } finally {
      await deleteCollectionsByTitle(`E2E hostile batch ${token}`);
      if (adminId) {
        await CollectionBatchModel.deleteMany({ createdBy: adminId });
        await AuditLogModel.deleteMany({ actorUserId: adminId });
      }
      await deleteMockUser(email);
    }
  });
});
