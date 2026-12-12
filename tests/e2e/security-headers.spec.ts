import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { GridFSBucket } from "mongodb";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";
import { X_ROBOTS_TAG_VALUE } from "@/lib/security/bot-guard";

registerTestCohortReservationCleanup();

// Minimal valid 1x1 PNG so the test does not depend on any file under public/.
const SLIP_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("HTTP security headers, CSP compliance, and GridFS hardening", () => {
  test("sets hardened response headers and omits X-Powered-By on GET /", async ({ request }) => {
    const res = await request.get("/", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers["x-powered-by"]).toBeUndefined();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  test("renders / and /dashboard with zero CSP violations", async ({ context, page }) => {
    const cspViolations: string[] = [];
    await page.addInitScript(() => {
      (window as unknown as { __cspViolations?: string[] }).__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        (window as unknown as { __cspViolations?: string[] }).__cspViolations?.push(
          `${event.violatedDirective}:${event.blockedURI}`
        );
      });
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน" })).toBeVisible();

    await loginAs(context, {
      email: `sec-headers-${randomUUID()}@ubu.ac.th`,
      name: "Security Headers Member",
      status: "active",
    });
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "รายการของฉัน" })).toBeVisible();

    const violations = await page.evaluate(
      () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? []
    );
    expect(violations).toEqual(cspViolations);
  });

  test("serves GridFS slip files with nosniff, sandbox CSP, inline disposition, and noindex", async ({ context }) => {
    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const memberEmail = `sec-slip-${token}@ubu.ac.th`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberName = `สมาชิกทดสอบ Header ${token.slice(0, 8)}`;
    let studentRecordId: string | null = null;
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;
    let slipId: mongoose.Types.ObjectId | null = null;
    let gridfsFileId: mongoose.Types.ObjectId | null = null;

    try {
      await connectE2eDb();
      studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
      await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
      const member = await UserModel.findOne({ email: memberEmail }).lean();
      if (!member) throw new Error("Failed to seed member");

      const bucket = new GridFSBucket(mongoose.connection.db!, { bucketName: "slips" });
      gridfsFileId = await new Promise<mongoose.Types.ObjectId>((resolve, reject) => {
        const stream = bucket.openUploadStream(`sec-test-${token}.png`, {
          metadata: { contentType: "image/png" },
        });
        stream.once("error", reject);
        stream.once("finish", () => resolve(stream.id as mongoose.Types.ObjectId));
        stream.end(SLIP_BYTES);
      });

      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: `E2E Security Header Slip ${token}`,
        reason: "ทดสอบ header การดาวน์โหลดไฟล์สลิป",
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{
          userId: member._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: memberName,
        }],
      });
      collectionId = collection._id;

      const payment = await PaymentModel.create({
        groupId,
        collectionId: collection._id,
        userId: member._id,
        studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "pending_review",
      });
      paymentId = payment._id;

      const slip = await SlipSubmissionModel.create({
        groupId,
        paymentId: payment._id,
        userId: member._id,
        gridfsFileId,
        fileHash: `e2e-sec-header-slip-${token}`,
        mimeType: "image/png",
        fileSize: SLIP_BYTES.length,
        submittedPaidAmountSatang: 10_000,
      });
      slipId = slip._id;

      await loginAs(context, {
        email: memberEmail,
        name: memberName,
        status: "active",
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        studentRecordId,
      });

      const res = await context.request.get(`/api/slips/${slip._id}/file`, { maxRedirects: 0 });
      expect(res.status()).toBe(200);
      const headers = res.headers();
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["content-disposition"]).toBe("inline");
      expect(headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
      expect(headers["x-robots-tag"]).toBe(X_ROBOTS_TAG_VALUE);
    } finally {
      await connectE2eDb();
      if (gridfsFileId) {
        const bucket = new GridFSBucket(mongoose.connection.db!, { bucketName: "slips" });
        await bucket.delete(gridfsFileId).catch(() => {});
      }
      if (slipId) await SlipSubmissionModel.deleteOne({ _id: slipId, groupId });
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId, groupId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId, groupId });
      await deleteMockUser(memberEmail);
      if (studentRecordId) await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
});
