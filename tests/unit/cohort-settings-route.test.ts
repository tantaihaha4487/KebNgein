import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createCohortSettingsPost } from "@/app/api/admin/[cohort]/settings/handler";
import type { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { AuditLogModel, CohortGroupModel, DEFAULT_EMAIL_BODY, LEGACY_DEFAULT_EMAIL_BODIES } from "@/lib/db/models";
import { getCohortSettings, getEditableCohortSettings } from "@/lib/cohorts";
import { processCohortSettingsAudits } from "@/lib/cohorts/settings-audit-outbox";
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
  settingsRevision: 0,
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
    body: JSON.stringify({ settingsRevision: 0, ...payload }),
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

test("settings route preserves existing bank account settings on a partial save", async () => {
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
    $unset: { "settings.settingsRevision": "", "settings.promptPayEnabled": "", "settings.bankTransferEnabled": "" },
  });
  const post = createCohortSettingsPost(buildGuard(cohort._id));

  const unrelatedSave = await postSettings(post, { adminSlipEmailsEnabled: true, promptPayId: "081-234-5678" });
  assert.equal(unrelatedSave.status, 200);
  const editor = (await unrelatedSave.json()).settings;
  assert.equal(editor.settingsRevision, 1);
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
  assert.equal((await postSettings(post, { settingsRevision: 1, promptPayEnabled: true })).status, 200);
  await assertVisibleChannels("0812345678", "");
  assert.equal((await postSettings(post, { settingsRevision: 2, bankTransferEnabled: true })).status, 200);
  await assertVisibleChannels("0812345678", "9876543210");
  assert.equal((await postSettings(post, { settingsRevision: 3, promptPayEnabled: false })).status, 200);
  await assertVisibleChannels("", "9876543210");
  assert.equal((await postSettings(post, { settingsRevision: 4, bankTransferEnabled: false })).status, 200);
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

test("a stale settings editor cannot restore an old transfer destination or unrelated settings", async () => {
  const cohort = await CohortGroupModel.create({
    _id: TEST_GROUP_ID,
    cohortCode: "65",
    settings: {
      bankTransferEnabled: true,
      bankName: "Custom bank",
      bankAccountNumber: "1234567890",
      bankAccountName: "Old holder",
    },
  });
  const first = createCohortSettingsPost(buildGuard(cohort._id));
  const second = createCohortSettingsPost(buildGuard(cohort._id));
  const saved = await postSettings(first, { bankAccountNumber: "9876543210", treasuryOpeningBalanceBaht: 250 });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).settings.settingsRevision, 1);

  const stale = await postSettings(second, {
    bankTransferEnabled: true,
    bankName: "Custom bank",
    bankAccountNumber: "1234567890",
    bankAccountName: "New holder",
    treasuryOpeningBalanceBaht: 0,
  });
  assert.equal(stale.status, 409);
  const latest = (await stale.json()).settings;
  assert.equal(latest.settingsRevision, 1);
  assert.equal(latest.bankAccountNumber, "9876543210");
  assert.equal(latest.bankAccountName, "Old holder");
  assert.equal(latest.treasuryOpeningBalanceBaht, 250);
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id }), 2);

  const oldClient = await postSettings(second, { settingsRevision: undefined, adminSlipEmailsEnabled: true });
  assert.equal(oldClient.status, 409);
  assert.equal((await oldClient.json()).settings.settingsRevision, 1);
  const next = await postSettings(second, { settingsRevision: 1, bankAccountName: "New holder" });
  assert.equal(next.status, 200);
  const final = (await next.json()).settings;
  assert.equal(final.settingsRevision, 2);
  assert.equal(final.bankAccountName, "New holder");
  assert.equal(final.bankAccountNumber, "9876543210");
  assert.equal(final.treasuryOpeningBalanceBaht, 250);
});

test("only one concurrent save can commit at a settings revision", async () => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));
  const results = await Promise.all([
    postSettings(post, { adminSlipEmailsEnabled: true }),
    postSettings(post, { treasuryOpeningBalanceBaht: 10 }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  const saved = await getEditableCohortSettings(cohort._id);
  assert.equal(saved.settingsRevision, 1);
  assert.notEqual(saved.adminSlipEmailsEnabled, saved.treasuryOpeningBalanceSatang === 1000);
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id, action: "updated" }), 1);
});

test("a partially delivered settings audit is recovered once after the change commits", async (t) => {
  const cohort = await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65" });
  const post = createCohortSettingsPost(buildGuard(cohort._id));
  const updateOne = AuditLogModel.updateOne.bind(AuditLogModel);
  const auditFailure = t.mock.method(AuditLogModel, "updateOne", (...args: Parameters<typeof updateOne>) => {
    const update = args[1];
    if (update && "$setOnInsert" in update && update.$setOnInsert?.action === "bank_account_changed") {
      throw new Error("fixture audit delivery failed");
    }
    return updateOne(...args);
  });
  const response = await postSettings(post, {
    bankTransferEnabled: true,
    bankName: "Test Bank",
    bankAccountNumber: "123-4-56789-0",
    bankAccountName: "Bank holder 123-4-56789-0",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).settings.settingsRevision, 1);
  const withPending = await CohortGroupModel.findById(cohort._id).select("+pendingSettingsAudit").lean();
  assert.equal(withPending?.settings.bankAccountNumber, "1234567890");
  const pending = withPending?.pendingSettingsAudit;
  assert.ok(pending);
  assert.equal(pending.entries.length, 2);
  assert.doesNotMatch(JSON.stringify(pending), /1234567890|123-4-56789-0/);
  assert.equal((await CohortGroupModel.findById(cohort._id).lean())?.pendingSettingsAudit, undefined);
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id }), 1);
  assert.equal((await postSettings(post, { settingsRevision: 1, adminSlipEmailsEnabled: true })).status, 503);
  assert.deepEqual(await processCohortSettingsAudits(), { delivered: 0, deferred: 1 });

  auditFailure.mock.restore();
  await CohortGroupModel.updateOne(
    { _id: cohort._id },
    { $set: { "pendingSettingsAudit.nextAttemptAt": new Date(0) } },
    { timestamps: false },
  );
  assert.deepEqual(await processCohortSettingsAudits(), { delivered: 1, deferred: 0 });
  assert.deepEqual(await processCohortSettingsAudits(), { delivered: 0, deferred: 0 });
  const recovered = await CohortGroupModel.findById(cohort._id).select("+pendingSettingsAudit").lean();
  assert.equal(recovered?.pendingSettingsAudit, undefined);
  assert.equal(recovered?.settings.settingsRevision, 1);
  assert.equal(recovered?.settings.adminSlipEmailsEnabled, false);
  const audits = await AuditLogModel.find({ groupId: cohort._id }).lean();
  assert.equal(audits.length, 2);
  assert.deepEqual(audits.map((audit) => String(audit._id)).sort(), pending.entries.map((entry) => String(entry.operationId)).sort());
  assert.ok(audits.every((audit) => audit.createdAt.getTime() === pending.occurredAt.getTime()));
  assert.doesNotMatch(JSON.stringify(audits), /1234567890|123-4-56789-0/);
});

test("changing only the PromptPay recipient records a dedicated audit without a raw ID", async () => {
  const cohort = await CohortGroupModel.create({
    _id: TEST_GROUP_ID,
    cohortCode: "65",
    settings: { promptPayEnabled: true, promptPayId: "0812345678", promptPayRecipientName: "Old payee" },
  });
  const post = createCohortSettingsPost(buildGuard(cohort._id));
  assert.equal((await postSettings(post, { promptPayRecipientName: "New payee" })).status, 200);
  const entry = await AuditLogModel.findOne({ groupId: cohort._id, action: "promptpay_recipient_name_changed" }).lean();
  assert.ok(entry);
  assert.equal(entry.metadata.previousRecipientName, "Old payee");
  assert.equal(entry.metadata.nextRecipientName, "New payee");
  assert.equal(entry.metadata.next, "081•••5678");
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id, action: "promptpay_id_changed" }), 0);
});

test("reading a legacy default resolves the current template without writing settings", async () => {
  const legacy = LEGACY_DEFAULT_EMAIL_BODIES[0];
  const cohort = await CohortGroupModel.create({
    _id: TEST_GROUP_ID,
    cohortCode: "65",
    settings: { emailTemplateBody: legacy },
  });
  assert.equal((await getEditableCohortSettings(cohort._id)).emailTemplateBody, DEFAULT_EMAIL_BODY);
  assert.equal((await getCohortSettings(cohort._id)).emailTemplateBody, DEFAULT_EMAIL_BODY);
  const raw = await CohortGroupModel.findById(cohort._id).lean();
  assert.equal(raw?.settings.emailTemplateBody, legacy);
  assert.equal(raw.settings.settingsRevision, 0);
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id }), 0);

  const post = createCohortSettingsPost(buildGuard(cohort._id));
  const response = await postSettings(post, { emailTemplateBody: "Edited template {paymentUrl}" });
  assert.equal(response.status, 200);
  assert.equal((await getEditableCohortSettings(cohort._id)).emailTemplateBody, "Edited template {paymentUrl}");
  assert.equal(await AuditLogModel.countDocuments({ groupId: cohort._id }), 1);
});
