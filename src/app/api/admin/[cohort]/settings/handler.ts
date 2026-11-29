import { apiAdminCohortSettingsRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { CohortGroupModel, type CohortSettingsDoc } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { validatePromptPayId, maskPromptPayId } from "@/lib/validation/promptpay-id";
import { maskBankAccountNumber, validateBankAccountSettings } from "@/lib/validation/bank-account";
import { validateEmailTemplate, formatEmailTemplateError } from "@/lib/email/template";
import { getEditableCohortSettings, toCohortSettingsFormValues } from "@/lib/cohorts";
import { bahtToSatang, isValidAmountBaht } from "@/lib/validation/amount";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";

const SYSTEM_SETTINGS_FIELDS = new Set([
  "emailSendingEnabled",
  "ocrEnabled",
  "autoCyclesEnabled",
  "automaticCyclesEnabled",
  "appDisplayName",
  "pwaDisplayName",
  "currentAcademicYear",
]);

const COHORT_SETTINGS_FIELDS = new Set([
  "promptPayEnabled",
  "promptPayId",
  "promptPayRecipientName",
  "bankTransferEnabled",
  "bankName",
  "bankAccountNumber",
  "bankAccountName",
  "emailTemplateSubject",
  "emailTemplateBody",
  "includeAdminsInCollections",
  "adminSlipEmailsEnabled",
  "sendCycleNoticesInstantly",
  "defaultCycleSendTime",
  "defaultUrgentDueBehavior",
  "treasuryOpeningBalanceBaht",
]);

/** Kept pure so the route's system/cohort settings boundary can be checked without MongoDB. */
export function hasSystemSettingsFields(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.keys(value).some((key) => SYSTEM_SETTINGS_FIELDS.has(key));
}

function isTimeOfDay(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

type CohortGuard = typeof requireCohortAdminForRoute;

/** Cohort settings only. System settings live at /admin/system/settings. */
export function createCohortSettingsPost(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    // Authorize before parsing, so unauthenticated callers learn nothing from validation errors.
    let admin;
    let cohort;
    let groupId: string;
    try {
      const context = await guard(params);
      admin = context.user;
      cohort = context.cohort;
      groupId = context.groupId;
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const rawBody = bodyRead.value;
    if (hasSystemSettingsFields(rawBody)) {
      return NextResponse.json(
        { error: messages.error },
        { status: 400 }
      );
    }
    if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json({ error: messages.error2 }, { status: 400 });
    }
    const body = rawBody as Partial<ReturnType<typeof toCohortSettingsFormValues>>;
    if (Object.keys(rawBody).some((key) => !COHORT_SETTINGS_FIELDS.has(key))) {
      return NextResponse.json({ error: messages.error2 }, { status: 400 });
    }

    const stringFields = [
      "promptPayId",
      "promptPayRecipientName",
      "bankName",
      "bankAccountNumber",
      "bankAccountName",
      "emailTemplateSubject",
      "emailTemplateBody",
      "defaultCycleSendTime",
      "defaultUrgentDueBehavior",
    ] as const;
    const booleanFields = [
      "promptPayEnabled",
      "bankTransferEnabled",
      "includeAdminsInCollections",
      "adminSlipEmailsEnabled",
      "sendCycleNoticesInstantly",
    ] as const;
    if (
      stringFields.some((key) => body[key] !== undefined && typeof body[key] !== "string") ||
      booleanFields.some((key) => body[key] !== undefined && typeof body[key] !== "boolean") ||
      (body.treasuryOpeningBalanceBaht !== undefined && typeof body.treasuryOpeningBalanceBaht !== "number")
    ) {
      return NextResponse.json({ error: messages.error2 }, { status: 400 });
    }
    if (body.defaultUrgentDueBehavior !== undefined &&
        body.defaultUrgentDueBehavior !== "today" && body.defaultUrgentDueBehavior !== "tomorrow") {
      return NextResponse.json({ error: messages.error3 }, { status: 400 });
    }

    if (body.defaultCycleSendTime !== undefined && !isTimeOfDay(body.defaultCycleSendTime)) {
      return NextResponse.json({ error: messages.error4 }, { status: 400 });
    }
    const openingBalanceBaht = body.treasuryOpeningBalanceBaht;
    if (openingBalanceBaht !== undefined && (!isValidAmountBaht(openingBalanceBaht) || openingBalanceBaht < 0)) {
      return NextResponse.json(
        { error: messages.error5 },
        { status: 400 }
      );
    }

    const beforeCohort = await getEditableCohortSettings(groupId);
    const changes: Partial<CohortSettingsDoc> = {};
    const promptPayDetailsSubmitted = body.promptPayId !== undefined || body.promptPayRecipientName !== undefined;
    const promptPayEnabled = body.promptPayEnabled ?? beforeCohort.promptPayEnabled;
    if (promptPayDetailsSubmitted || body.promptPayEnabled !== undefined) {
      changes.promptPayEnabled = promptPayEnabled;
      if (promptPayDetailsSubmitted || promptPayEnabled) {
        const promptPayResult = validatePromptPayId(body.promptPayId ?? beforeCohort.promptPayId ?? "");
        if (!promptPayResult.valid) {
          return NextResponse.json({ error: promptPayResult.error }, { status: 400 });
        }
        if (promptPayEnabled && promptPayResult.value === "") {
          return NextResponse.json({ error: messages.promptPayRequired }, { status: 400 });
        }
        const recipientNameResult = normalizePromptPayRecipientName(
          body.promptPayRecipientName ?? beforeCohort.promptPayRecipientName ?? ""
        );
        if (!recipientNameResult.valid) {
          return NextResponse.json({ error: recipientNameResult.error }, { status: 400 });
        }
        changes.promptPayId = promptPayResult.value;
        changes.promptPayRecipientName = recipientNameResult.value;
      }
    }

    const bankDetailsSubmitted = body.bankName !== undefined ||
      body.bankAccountNumber !== undefined || body.bankAccountName !== undefined;
    const bankTransferEnabled = body.bankTransferEnabled ?? beforeCohort.bankTransferEnabled;
    if (bankDetailsSubmitted || body.bankTransferEnabled !== undefined) {
      changes.bankTransferEnabled = bankTransferEnabled;
      if (bankDetailsSubmitted || bankTransferEnabled) {
        const bankResult = validateBankAccountSettings({
          bankName: body.bankName ?? beforeCohort.bankName,
          bankAccountNumber: body.bankAccountNumber ?? beforeCohort.bankAccountNumber,
          bankAccountName: body.bankAccountName ?? beforeCohort.bankAccountName,
        });
        if (!bankResult.valid) {
          return NextResponse.json({ error: bankResult.error }, { status: 400 });
        }
        if (bankTransferEnabled && !bankResult.configured) {
          return NextResponse.json({ error: messages.bankAccountRequired }, { status: 400 });
        }
        Object.assign(changes, bankResult.value);
      }
    }

    if (body.emailTemplateSubject !== undefined || body.emailTemplateBody !== undefined) {
      const subject = body.emailTemplateSubject ?? beforeCohort.emailTemplateSubject ?? "";
      const templateBody = body.emailTemplateBody ?? beforeCohort.emailTemplateBody ?? "";
      const templateResult = validateEmailTemplate(subject, templateBody);
      if (!templateResult.valid) {
        return NextResponse.json(
          { error: templateResult.errors.map(formatEmailTemplateError).join(", ") },
          { status: 400 }
        );
      }
      changes.emailTemplateSubject = subject;
      changes.emailTemplateBody = templateBody;
    }
    if (body.includeAdminsInCollections !== undefined) changes.includeAdminsInCollections = body.includeAdminsInCollections;
    if (body.adminSlipEmailsEnabled !== undefined) changes.adminSlipEmailsEnabled = body.adminSlipEmailsEnabled;
    if (body.sendCycleNoticesInstantly !== undefined) changes.sendCycleNoticesInstantly = body.sendCycleNoticesInstantly;
    if (body.defaultCycleSendTime !== undefined) changes.defaultCycleSendTime = body.defaultCycleSendTime;
    if (body.defaultUrgentDueBehavior !== undefined) changes.defaultUrgentDueBehavior = body.defaultUrgentDueBehavior;
    if (openingBalanceBaht !== undefined) changes.treasuryOpeningBalanceSatang = bahtToSatang(openingBalanceBaht);

    const fields = Object.keys(changes) as (keyof CohortSettingsDoc)[];
    const changedFields = fields.filter((key) => beforeCohort[key] !== changes[key]);
    if (changedFields.length === 0) {
      return NextResponse.json({ ok: true, settings: toCohortSettingsFormValues(beforeCohort) });
    }

    // Match the details we validated or will audit, including when only a channel switch changes.
    const previousFields = new Set(fields);
    if (changes.promptPayEnabled !== undefined) {
      previousFields.add("promptPayId").add("promptPayRecipientName");
    }
    if (changes.bankTransferEnabled !== undefined) {
      previousFields.add("bankName").add("bankAccountNumber").add("bankAccountName");
    }
    const previous = Object.fromEntries(Array.from(previousFields, (key) => {
      const value = beforeCohort[key];
      const wasDisabled = (key === "promptPayEnabled" || key === "bankTransferEnabled") && value === false;
      return [`settings.${key}`, wasDisabled ? { $ne: true } : value ?? null];
    }));
    const updated = await CohortGroupModel.findOneAndUpdate(
      { _id: cohort._id, ...previous },
      { $set: Object.fromEntries(fields.map((key) => [`settings.${key}`, changes[key]])) },
      { returnDocument: "after" }
    ).lean();
    if (!updated) {
      return NextResponse.json({ error: messages.settingsChanged }, { status: 409 });
    }
    const nextCohort = updated.settings;
    const auditScope = {
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "settings" as const,
      entityType: "CohortGroup",
      entityId: cohort._id,
    };
    await writeAuditLog({
      ...auditScope,
      action: "updated",
      metadata: { changedFields },
    });
    if (changedFields.includes("promptPayId") || changedFields.includes("promptPayEnabled")) {
      await writeAuditLog({
        ...auditScope,
        action: "promptpay_id_changed",
        metadata: {
          previous: maskPromptPayId(beforeCohort.promptPayId ?? ""),
          next: maskPromptPayId(nextCohort.promptPayId ?? ""),
          previousEnabled: beforeCohort.promptPayEnabled,
          nextEnabled: nextCohort.promptPayEnabled === true,
        },
      });
    }
    if (
      changedFields.includes("bankTransferEnabled") || changedFields.includes("bankName") ||
      changedFields.includes("bankAccountNumber") || changedFields.includes("bankAccountName")
    ) {
      await writeAuditLog({
        ...auditScope,
        action: "bank_account_changed",
        metadata: {
          previous: {
            enabled: beforeCohort.bankTransferEnabled,
            bankName: beforeCohort.bankName ?? "",
            bankAccountNumber: maskBankAccountNumber(beforeCohort.bankAccountNumber ?? ""),
            bankAccountName: beforeCohort.bankAccountName ?? "",
          },
          next: {
            enabled: nextCohort.bankTransferEnabled === true,
            bankName: nextCohort.bankName ?? "",
            bankAccountNumber: maskBankAccountNumber(nextCohort.bankAccountNumber ?? ""),
            bankAccountName: nextCohort.bankAccountName ?? "",
          },
        },
      });
    }

    return NextResponse.json({ ok: true, settings: toCohortSettingsFormValues(nextCohort) });
  };
}
