import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createCohortSettingsPost } from "@/app/api/admin/[cohort]/settings/handler";
import type { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(() => clearCollections("cohortgroups", "auditlogs"));

function buildGuard(cohortId: mongoose.Types.ObjectId): typeof requireCohortAdminForRoute {
  return (async () => ({
    user: {
      id: new mongoose.Types.ObjectId().toString(),
      email: "admin@ubu.ac.th",
      isSuperAdmin: true,
    },
    cohort: { _id: cohortId, cohortCode: "65", status: "active" },
    cohortCode: "65",
    groupId: String(cohortId),
  })) as unknown as typeof requireCohortAdminForRoute;
}

const basePayload = {
  promptPayId: "",
  emailTemplateSubject: "เก็บเงิน: {collectionTitle}",
  emailTemplateBody: "สวัสดี {memberName}\n{paymentChannels}\n{paymentUrl}",
  includeAdminsInCollections: true,
  adminSlipEmailsEnabled: false,
  sendCycleNoticesInstantly: true,
  defaultCycleSendTime: "08:00",
  defaultUrgentDueBehavior: "today" as const,
  treasuryOpeningBalanceBaht: 0,
};

test("settings route saves bank account settings, normalizes account number, and masks audit log", async () => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const res = await post(
    new Request("http://localhost/api/admin/65/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        bankName: "  ธนาคารกสิกรไทย (KBANK)  ",
        bankAccountNumber: "123-4-56789-0",
        bankAccountName: "  บัญชีกลางรุ่น 65  ",
      }),
    }),
    { params: Promise.resolve({ cohort: "65" }) }
  );

  assert.equal(res.status, 200);
  const updated = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(updated?.settings.bankName, "ธนาคารกสิกรไทย (KBANK)");
  assert.equal(updated?.settings.bankAccountNumber, "1234567890");
  assert.equal(updated?.settings.bankAccountName, "บัญชีกลางรุ่น 65");

  const audit = await AuditLogModel.findOne({ groupId: cohort._id, action: "bank_account_changed" }).lean();
  assert.ok(audit);
  const metadata = audit.metadata as {
    previous: { bankName: string; bankAccountNumber: string; bankAccountName: string };
    next: { bankName: string; bankAccountNumber: string; bankAccountName: string };
  };
  assert.equal(metadata.next.bankName, "ธนาคารกสิกรไทย (KBANK)");
  assert.equal(metadata.next.bankAccountNumber, "123•••7890");
  assert.equal(metadata.next.bankAccountName, "บัญชีกลางรุ่น 65");
  assert.ok(!JSON.stringify(audit).includes("1234567890"));
});

test("settings route rejects partial bank account fields with 400", async () => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const res = await post(
    new Request("http://localhost/api/admin/65/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        bankName: "ธนาคารไทยพาณิชย์ (SCB)",
        bankAccountNumber: "",
        bankAccountName: "บัญชีกลางรุ่น 65",
      }),
    }),
    { params: Promise.resolve({ cohort: "65" }) }
  );

  assert.equal(res.status, 400);
  const body = (await res.json()) as { error: string };
  assert.match(body.error, /เลขบัญชีธนาคาร/);
});

test("settings route preserves existing bank account settings when omitted by older callers", async () => {
  const cohort = await CohortGroupModel.create({
    _id: TEST_GROUP_ID,
    cohortCode: "65",
    settings: {
      bankName: "ธนาคารกรุงไทย (KTB)",
      bankAccountNumber: "9876543210",
      bankAccountName: "บัญชีรุ่น 65",
    },
  });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const res = await post(
    new Request("http://localhost/api/admin/65/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(basePayload),
    }),
    { params: Promise.resolve({ cohort: "65" }) }
  );

  assert.equal(res.status, 200);
  const updated = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(updated?.settings.bankName, "ธนาคารกรุงไทย (KTB)");
  assert.equal(updated?.settings.bankAccountNumber, "9876543210");
  assert.equal(updated?.settings.bankAccountName, "บัญชีรุ่น 65");
});
