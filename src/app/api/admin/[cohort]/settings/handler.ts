import { apiAdminCohortSettingsRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { CohortGroupModel, type CohortSettingsDoc } from "@/lib/db/models";
import { validatePromptPayId } from "@/lib/validation/promptpay-id";
import { validateBankAccountSettings } from "@/lib/validation/bank-account";
import { validateEmailTemplate, formatEmailTemplateError } from "@/lib/email/template";
import { getEditableCohortSettings, toCohortSettingsFormValues, toEditableCohortSettings } from "@/lib/cohorts";
import { buildSettingsAudit, flushCohortSettingsAudit } from "@/lib/cohorts/settings-audit-outbox";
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
  "settingsRevision",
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

function settingsConflict(latest: CohortSettingsDoc) {
  return NextResponse.json({
    error: messages.settingsChanged,
    settings: toCohortSettingsFormValues(latest),
  }, { status: 409 });
}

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
    const revision = body.settingsRevision;
    if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0)) {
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

    const current = await CohortGroupModel.findById(cohort._id, { settings: 1 })
      .select("+pendingSettingsAudit").lean();
    if (!current) throw new Error(`Cohort ${groupId} not found`);
    const beforeCohort = toEditableCohortSettings(current.settings);
    if (revision === undefined || revision !== beforeCohort.settingsRevision) {
      return settingsConflict(beforeCohort);
    }
    const changes: Partial<Omit<CohortSettingsDoc, "settingsRevision">> = {};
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

    const changedFields = (Object.keys(changes) as (keyof typeof changes)[])
      .filter((key) => beforeCohort[key] !== changes[key]);
    if (changedFields.length === 0) {
      return NextResponse.json({ ok: true, settings: toCohortSettingsFormValues(beforeCohort) });
    }

    // Never overwrite a still-undelivered audit batch. The next save or the
    // notification cron can finish it even after a process restart.
    if (current.pendingSettingsAudit && !await flushCohortSettingsAudit(cohort._id, current.pendingSettingsAudit)) {
      return NextResponse.json({ error: messages.settingsAuditPending }, { status: 503 });
    }
    const pendingSettingsAudit = buildSettingsAudit(admin, beforeCohort, { ...beforeCohort, ...changes }, changedFields);
    const settingsFields = Object.fromEntries(changedFields.map((key) => [`settings.${key}`, changes[key]]));
    const updated = await CohortGroupModel.findOneAndUpdate(
      {
        _id: cohort._id,
        "settings.settingsRevision": revision === 0 ? { $in: [0, null] } : revision,
        pendingSettingsAudit: { $exists: false },
      },
      {
        $set: {
          ...settingsFields,
          "settings.settingsRevision": revision + 1,
          pendingSettingsAudit,
        },
      },
      { returnDocument: "after", runValidators: true },
    ).lean();
    if (!updated) {
      return settingsConflict(await getEditableCohortSettings(groupId));
    }

    // Return the committed settings even when audit delivery must be retried.
    await flushCohortSettingsAudit(cohort._id, pendingSettingsAudit);
    return NextResponse.json({ ok: true, settings: toCohortSettingsFormValues(toEditableCohortSettings(updated.settings)) });
  };
}
