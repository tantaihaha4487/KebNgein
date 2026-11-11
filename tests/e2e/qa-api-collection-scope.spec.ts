import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test, type APIResponse, type TestInfo } from "@playwright/test";
import {
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  MemberBalanceLedgerModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const invalidCollectionId = "not-a-valid-collection-id";

function editBody(token: string) {
  return {
    title: `E2E scope edit ${token}`,
    reason: "ทดสอบขอบเขต cohort",
    amountBaht: 125,
    dueDate: "2030-01-15",
  };
}

async function expectNotFound(response: APIResponse, label: string): Promise<void> {
  expect(response.status(), label).toBe(404);
  const body = await response.json() as { error?: unknown };
  expect(body.error, label).toEqual(expect.any(String));
}

async function attachBrowserDiagnostics(
  testInfo: TestInfo,
  label: string,
  consoleErrors: string[],
  failedRequests: string[],
): Promise<void> {
  await testInfo.attach(`${label}-browser-diagnostics.json`, {
    body: JSON.stringify({ consoleErrors, failedRequests }, null, 2),
    contentType: "application/json",
  });
}

test.describe("QA: collection edit/cancel cohort scope and invalid IDs", () => {
  test.describe.configure({ mode: "serial" });

  test("rejects invalid collection IDs before any collection, payment, or audit mutation", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const adminEmail = `e2e-qa-api-collection-invalid-${token}@ubu.ac.th`;
    const cohort = await createRandomTestCohort();
    let adminId = "";
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("requestfailed", (request) => {
      failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText ?? "unknown"}`);
    });

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E invalid collection ID admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}`, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      await connectE2eDb();
      const before = {
        collections: await CollectionModel.countDocuments({ groupId: cohort.groupId }),
        payments: await PaymentModel.countDocuments({ groupId: cohort.groupId }),
        audits: await AuditLogModel.countDocuments({ groupId: cohort.groupId }),
      };

      const cancelPreview = await context.request.get(
        `/api/admin/${cohort.cohortCode}/collections/${invalidCollectionId}/cancel/preview`,
      );
      await expectNotFound(cancelPreview, "invalid cancellation preview ID");

      const cancelConfirm = await context.request.post(
        `/api/admin/${cohort.cohortCode}/collections/${invalidCollectionId}/cancel`,
        { data: { reason: "ไม่ควรมีผล", previewHash: "0".repeat(64) } },
      );
      await expectNotFound(cancelConfirm, "invalid cancellation confirm ID");

      const editPreview = await context.request.post(
        `/api/admin/${cohort.cohortCode}/collections/${invalidCollectionId}/edit/preview`,
        { data: editBody(token) },
      );
      await expectNotFound(editPreview, "invalid edit preview ID");

      const editCommit = await context.request.put(
        `/api/admin/${cohort.cohortCode}/collections/${invalidCollectionId}`,
        { data: { ...editBody(token), previewHash: "0".repeat(64) } },
      );
      await expectNotFound(editCommit, "invalid edit commit ID");

      await expect.poll(() => CollectionModel.countDocuments({ groupId: cohort.groupId })).toBe(before.collections);
      await expect.poll(() => PaymentModel.countDocuments({ groupId: cohort.groupId })).toBe(before.payments);
      await expect.poll(() => AuditLogModel.countDocuments({ groupId: cohort.groupId })).toBe(before.audits);
      expect(consoleErrors, "unexpected browser console errors").toEqual([]);
      expect(failedRequests, "unexpected failed browser requests").toEqual([]);
    } finally {
      await attachBrowserDiagnostics(testInfo, "invalid-collection-id", consoleErrors, failedRequests);
      await connectE2eDb();
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: cohort.groupId });
    }
  });

  test("denies a group admin from another cohort on cancellation and edit preview/commit", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const adminEmail = `e2e-qa-api-collection-cross-admin-${token}@ubu.ac.th`;
    const memberEmail = `e2e-qa-api-collection-cross-member-${token}@ubu.ac.th`;
    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const targetGroupId = new mongoose.Types.ObjectId(target.groupId);
    const collectionId = new mongoose.Types.ObjectId();
    const paymentId = new mongoose.Types.ObjectId();
    const targetStudentRecordId = new mongoose.Types.ObjectId();
    let adminId = "";
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("requestfailed", (request) => {
      failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText ?? "unknown"}`);
    });

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E cross-cohort collection admin",
        isGroupAdmin: true,
        cohortCode: source.cohortCode,
        groupId: source.groupId,
        status: "active",
      });

      await connectE2eDb();
      const targetStudentId = randomTestStudentId(target.cohortCode);
      const targetMember = await UserModel.create({
        googleId: `mock-${memberEmail}`,
        email: memberEmail,
        name: "สมาชิกต่าง cohort",
        groupId: targetGroupId,
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        status: "active",
        studentRecordId: targetStudentRecordId,
        emailVerified: true,
        isMockUser: true,
      });
      await StudentRecordModel.create({
        _id: targetStudentRecordId,
        studentId: targetStudentId,
        fullName: "สมาชิกต่าง cohort",
        groupId: targetGroupId,
        status: "linked",
        linkedUserId: targetMember._id,
      });
      await CollectionModel.create({
        _id: collectionId,
        groupId: targetGroupId,
        type: "urgent",
        title: `E2E cross-cohort collection ${token}`,
        reason: "ทดสอบการปฏิเสธข้าม cohort",
        amountPerMemberSatang: 10_000,
        dueDate: new Date("2030-01-15T00:00:00.000Z"),
        status: "active",
        createdBy: targetMember._id,
        memberSnapshot: [{
          userId: targetMember._id,
          studentRecordId: targetStudentRecordId,
          studentId: targetStudentId,
          name: "สมาชิกต่าง cohort",
        }],
      });
      await PaymentModel.create({
        _id: paymentId,
        groupId: targetGroupId,
        collectionId,
        userId: targetMember._id,
        studentRecordId: targetStudentRecordId,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });

      await page.goto(`/admin/${source.cohortCode}`, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      const beforeCollection = await CollectionModel.findById(collectionId).lean();
      const beforePayment = await PaymentModel.findById(paymentId).lean();
      const beforeAudits = {
        source: await AuditLogModel.countDocuments({ groupId: source.groupId }),
        target: await AuditLogModel.countDocuments({ groupId: target.groupId }),
      };
      const beforeLedger = await MemberBalanceLedgerModel.countDocuments({ groupId: target.groupId });
      if (!beforeCollection || !beforePayment) throw new Error("Cross-cohort collection fixture was not created");

      const cancelPayload = { reason: "ไม่ควรมีผล", previewHash: "0".repeat(64) };
      const editPayload = { ...editBody(token), previewHash: "0".repeat(64) };
      const attempts = [
        ["target URL cancellation preview", () => context.request.get(`/api/admin/${target.cohortCode}/collections/${collectionId}/cancel/preview`)],
        ["target URL cancellation confirm", () => context.request.post(`/api/admin/${target.cohortCode}/collections/${collectionId}/cancel`, { data: cancelPayload })],
        ["target URL edit preview", () => context.request.post(`/api/admin/${target.cohortCode}/collections/${collectionId}/edit/preview`, { data: editBody(token) })],
        ["target URL edit commit", () => context.request.put(`/api/admin/${target.cohortCode}/collections/${collectionId}`, { data: editPayload })],
        ["source URL cancellation preview", () => context.request.get(`/api/admin/${source.cohortCode}/collections/${collectionId}/cancel/preview`)],
        ["source URL cancellation confirm", () => context.request.post(`/api/admin/${source.cohortCode}/collections/${collectionId}/cancel`, { data: cancelPayload })],
        ["source URL edit preview", () => context.request.post(`/api/admin/${source.cohortCode}/collections/${collectionId}/edit/preview`, { data: editBody(token) })],
        ["source URL edit commit", () => context.request.put(`/api/admin/${source.cohortCode}/collections/${collectionId}`, { data: editPayload })],
      ] as const;

      for (const [label, request] of attempts) {
        await expectNotFound(await request(), label);
      }

      const afterCollection = await CollectionModel.findById(collectionId).lean();
      const afterPayment = await PaymentModel.findById(paymentId).lean();
      expect(afterCollection).toMatchObject({
        status: beforeCollection.status,
        title: beforeCollection.title,
        amountPerMemberSatang: beforeCollection.amountPerMemberSatang,
      });
      expect(afterPayment).toMatchObject({
        status: beforePayment.status,
        originalAmountSatang: beforePayment.originalAmountSatang,
        netAmountDueSatang: beforePayment.netAmountDueSatang,
        mutationRevision: beforePayment.mutationRevision,
      });
      await expect.poll(() => AuditLogModel.countDocuments({ groupId: source.groupId })).toBe(beforeAudits.source);
      await expect.poll(() => AuditLogModel.countDocuments({ groupId: target.groupId })).toBe(beforeAudits.target);
      await expect.poll(() => MemberBalanceLedgerModel.countDocuments({ groupId: target.groupId })).toBe(beforeLedger);
      expect(consoleErrors, "unexpected browser console errors").toEqual([]);
      expect(failedRequests, "unexpected failed browser requests").toEqual([]);
    } finally {
      await attachBrowserDiagnostics(testInfo, "cross-cohort-collection", consoleErrors, failedRequests);
      await connectE2eDb();
      await PaymentModel.deleteMany({ _id: paymentId, groupId: targetGroupId });
      await CollectionModel.deleteOne({ _id: collectionId, groupId: targetGroupId });
      await AuditLogModel.deleteMany({ groupId: { $in: [source.groupId, target.groupId] } });
      await deleteMockUser(memberEmail);
      if (adminId) await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: source.groupId });
      await CohortGroupModel.deleteOne({ _id: target.groupId });
    }
  });
});
