import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createCohortSettingsPost } from "@/app/api/admin/[cohort]/settings/handler";
import type { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";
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

function postSettings(post: ReturnType<typeof createCohortSettingsPost>, payload: object) {
  return post(new Request("http://localhost/api/admin/65/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), { params: Promise.resolve({ cohort: "65" }) });
}

test("settings route saves bank account settings, normalizes account number, and masks audit log", async () => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const res = await post(
    new Request("http://localhost/api/admin/65/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...basePayload,
        bankTransferEnabled: true,
        bankName: "  ธนาคารกสิกรไทย (KBANK)  ",
        bankAccountNumber: "123-4-56789-0",
        bankAccountName: "  บัญชีกลางรุ่น 65  ",
      }),
    }),
    { params: Promise.resolve({ cohort: "65" }) }
  );

  assert.equal(res.status, 200);
  const updated = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(updated?.settings.bankTransferEnabled, true);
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
  assert.equal((await getCohortSettings(cohort._id)).bankAccountNumber, "");
});

test("legacy payment details remain dormant until enabled, and survive deactivation", async () => {
  const cohort = await CohortGroupModel.create({
    _id: TEST_GROUP_ID,
    cohortCode: "65",
    settings: {
      promptPayId: "0812345678",
      promptPayRecipientName: "พร้อมเพย์รุ่น 65",
      bankName: "ธนาคารกรุงไทย (KTB)",
      bankAccountNumber: "9876543210",
      bankAccountName: "บัญชีรุ่น 65",
    },
  });
  await CohortGroupModel.collection.updateOne({ _id: cohort._id }, {
    $unset: { "settings.promptPayEnabled": "", "settings.bankTransferEnabled": "" },
  });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const unrelatedSave = await postSettings(post, { adminSlipEmailsEnabled: true, promptPayId: "081-234-5678" });
  assert.equal(unrelatedSave.status, 200);
  const editor = (await unrelatedSave.json()).settings;
  assert.equal(editor.promptPayEnabled, false);
  assert.equal(editor.bankTransferEnabled, false);
  assert.equal(editor.promptPayId, "0812345678");
  assert.equal(editor.bankAccountNumber, "9876543210");

  const assertVisibleChannels = async (promptPayId: string, bankAccountNumber: string) => {
    const active = await getCohortSettings(cohort._id);
    assert.equal(active.promptPayId, promptPayId);
    assert.equal(active.promptPayRecipientName, promptPayId ? "พร้อมเพย์รุ่น 65" : "");
    assert.equal(active.bankAccountNumber, bankAccountNumber);
    assert.equal(active.bankName, bankAccountNumber ? "ธนาคารกรุงไทย (KTB)" : "");
    assert.equal(active.bankAccountName, bankAccountNumber ? "บัญชีรุ่น 65" : "");
  };
  await assertVisibleChannels("", "");
  assert.equal((await postSettings(post, { promptPayEnabled: true })).status, 200);
  await assertVisibleChannels("0812345678", "");
  assert.equal((await postSettings(post, { bankTransferEnabled: true })).status, 200);
  await assertVisibleChannels("0812345678", "9876543210");
  assert.equal((await postSettings(post, { promptPayEnabled: false })).status, 200);
  await assertVisibleChannels("", "9876543210");
  assert.equal((await postSettings(post, { bankTransferEnabled: false })).status, 200);
  await assertVisibleChannels("", "");

  const saved = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(saved?.settings.promptPayId, "0812345678");
  assert.equal(saved?.settings.bankAccountNumber, "9876543210");
  const audits = await AuditLogModel.find({
    groupId: cohort._id,
    action: { $in: ["promptpay_id_changed", "bank_account_changed"] },
  }).lean();
  assert.equal(audits.length, 4);
  const auditJson = JSON.stringify(audits);
  assert.match(auditJson, /081•••5678/);
  assert.match(auditJson, /987•••3210/);
  assert.doesNotMatch(auditJson, /0812345678|9876543210/);
});

test("settings route rejects enabling a channel without valid details", async () => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  assert.equal((await postSettings(post, { promptPayEnabled: true })).status, 400);
  assert.equal((await postSettings(post, { bankTransferEnabled: true })).status, 400);
  assert.equal((await postSettings(post, { promptPayEnabled: "true" })).status, 400);
  assert.equal((await postSettings(post, { promptPayEnabled: true, promptPayId: "0812345678", bankTransferEnabled: true })).status, 400);
  const saved = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(saved?.settings.promptPayEnabled, false);
  assert.equal(saved?.settings.bankTransferEnabled, false);
  assert.equal(saved?.settings.promptPayId, "");
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id }), 0);
});
