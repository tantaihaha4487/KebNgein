import { apiAdminSystemPaymentChannelsMessages as messages } from "@/i18n/messages/th/payments/payment-destination";

import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/session";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { buildSettingsAudit } from "@/lib/cohorts/settings-audit-outbox";
import { flushCentralPaymentChannelsAudit } from "@/lib/payment-destination/central-audit-outbox";
import { getCentralPaymentChannels, type CentralPaymentChannels } from "@/lib/payment-destination/server";
import { PAYMENT_CHANNEL_KEYS, type PaymentChannelSettings } from "@/lib/payment-destination/types";
import { validateBankAccountSettings } from "@/lib/validation/bank-account";
import { validatePromptPayId } from "@/lib/validation/promptpay-id";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";
import { authorizeSystemSuperAdmin } from "../../route-helpers";

const ALLOWED_FIELDS = new Set<string>(["settingsRevision", ...PAYMENT_CHANNEL_KEYS]);
const BOOLEAN_FIELDS = ["promptPayEnabled", "bankTransferEnabled"] as const;
const STRING_FIELDS = ["promptPayId", "promptPayRecipientName", "bankName", "bankAccountNumber", "bankAccountName"] as const;

type Dependencies = { authorize: typeof requireSuperAdmin };

function invalid(error: string = messages.invalidInput) {
  return NextResponse.json({ error, code: "INVALID_INPUT" }, { status: 400 });
}

function conflict(latestRevision: number) {
  return NextResponse.json(
    { error: messages.settingsChanged, code: "SETTINGS_CHANGED", settingsRevision: latestRevision },
    { status: 409 },
  );
}

/** Builds the next central values, applying the same channel rules as cohort settings. */
function nextChannels(
  before: PaymentChannelSettings,
  body: Partial<PaymentChannelSettings>,
): { ok: true; value: PaymentChannelSettings } | { ok: false; error: string } {
  const next = { ...before };

  const promptPayDetailsSubmitted = body.promptPayId !== undefined || body.promptPayRecipientName !== undefined;
  next.promptPayEnabled = body.promptPayEnabled ?? before.promptPayEnabled;
  if (promptPayDetailsSubmitted || next.promptPayEnabled) {
    const id = validatePromptPayId(body.promptPayId ?? before.promptPayId);
    if (!id.valid) return { ok: false, error: id.error };
    const recipient = normalizePromptPayRecipientName(body.promptPayRecipientName ?? before.promptPayRecipientName);
    if (!recipient.valid) return { ok: false, error: recipient.error };
    // New issuance needs an owner name with the ID, so the central account requires both to enable.
    if (next.promptPayEnabled && !id.value) return { ok: false, error: messages.promptPayRequired };
    if (next.promptPayEnabled && !recipient.value) return { ok: false, error: messages.promptPayRecipientRequired };
    next.promptPayId = id.value;
    next.promptPayRecipientName = recipient.value;
  }

  const bankDetailsSubmitted = body.bankName !== undefined ||
    body.bankAccountNumber !== undefined || body.bankAccountName !== undefined;
  next.bankTransferEnabled = body.bankTransferEnabled ?? before.bankTransferEnabled;
  if (bankDetailsSubmitted || next.bankTransferEnabled) {
    const bank = validateBankAccountSettings({
      bankName: body.bankName ?? before.bankName,
      bankAccountNumber: body.bankAccountNumber ?? before.bankAccountNumber,
      bankAccountName: body.bankAccountName ?? before.bankAccountName,
    });
    if (!bank.valid) return { ok: false, error: bank.error };
    if (next.bankTransferEnabled && !bank.configured) return { ok: false, error: messages.bankAccountRequired };
    Object.assign(next, bank.value);
  }
  return { ok: true, value: next };
}

function flat(settings: CentralPaymentChannels) {
  return {
    settingsRevision: settings.settingsRevision,
    ...Object.fromEntries(PAYMENT_CHANNEL_KEYS.map((key) => [key, settings[key]])),
  };
}

/** Super-admin-only central account. Full values are returned only through this guarded API. */
export function createPaymentChannelsHandlers(overrides: Partial<Dependencies> = {}) {
  const authorize = overrides.authorize ?? requireSuperAdmin;

  async function GET(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;
    const { response } = await authorizeSystemSuperAdmin(authorize);
    if (response) return response;
    return NextResponse.json(flat(await getCentralPaymentChannels()));
  }

  async function PATCH(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;
    const { admin, response } = await authorizeSystemSuperAdmin(authorize);
    if (response) return response;

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const raw = bodyRead.value;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return invalid();
    const body = raw as Record<string, unknown>;
    if (Object.keys(body).some((key) => !ALLOWED_FIELDS.has(key))) return invalid();
    const revision = body.settingsRevision;
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return invalid();
    if (
      BOOLEAN_FIELDS.some((key) => body[key] !== undefined && typeof body[key] !== "boolean") ||
      STRING_FIELDS.some((key) => body[key] !== undefined && typeof body[key] !== "string")
    ) {
      return invalid();
    }

    const before = await getCentralPaymentChannels();
    if (revision !== before.settingsRevision) return conflict(before.settingsRevision);
    const next = nextChannels(before, body as Partial<PaymentChannelSettings>);
    if (!next.ok) return invalid(next.error);
    const changedFields = PAYMENT_CHANNEL_KEYS.filter((key) => before[key] !== next.value[key]);
    if (changedFields.length === 0) return NextResponse.json(flat(before));

    // Never overwrite an undelivered audit batch; the next save or the cron finishes it.
    const current = await AppSettingsModel.findById(APP_SETTINGS_ID, { _id: 1 })
      .select("+pendingPaymentChannelsAudit").lean();
    if (current?.pendingPaymentChannelsAudit &&
        !await flushCentralPaymentChannelsAudit(current.pendingPaymentChannelsAudit)) {
      return NextResponse.json({ error: messages.auditPending, code: "AUDIT_PENDING" }, { status: 503 });
    }

    const pendingPaymentChannelsAudit = buildSettingsAudit(admin, before, next.value, changedFields);
    const updated = await AppSettingsModel.findOneAndUpdate(
      {
        _id: APP_SETTINGS_ID,
        "paymentChannels.settingsRevision": revision === 0 ? { $in: [0, null] } : revision,
        pendingPaymentChannelsAudit: { $exists: false },
      },
      {
        $set: {
          ...Object.fromEntries(changedFields.map((key) => [`paymentChannels.${key}`, next.value[key]])),
          "paymentChannels.settingsRevision": revision + 1,
          pendingPaymentChannelsAudit,
          updatedBy: admin.id,
        },
      },
      { returnDocument: "after", runValidators: true },
    ).lean();
    if (!updated) return conflict((await getCentralPaymentChannels()).settingsRevision);

    // The change is committed; a failed audit delivery is retried by the notification cron.
    await flushCentralPaymentChannelsAudit(pendingPaymentChannelsAudit);
    return NextResponse.json(flat(await getCentralPaymentChannels()));
  }

  return { GET, PATCH };
}
