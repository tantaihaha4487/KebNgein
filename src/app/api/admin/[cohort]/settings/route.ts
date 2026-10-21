import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { validatePromptPayId, maskPromptPayId } from "@/lib/validation/promptpay-id";
import { validateEmailTemplate, formatEmailTemplateError } from "@/lib/email/template";
import { getCohortSettings } from "@/lib/cohorts";
import { bahtToSatang, isValidAmountBaht, satangToBaht } from "@/lib/validation/amount";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";

type SettingsPayload = {
  promptPayId: string;
  promptPayRecipientName?: string;
  emailTemplateSubject: string;
  emailTemplateBody: string;
  includeAdminsInCollections: boolean;
  adminSlipEmailsEnabled: boolean;
  sendCycleNoticesInstantly: boolean;
  defaultCycleSendTime: string;
  defaultUrgentDueBehavior: "today" | "tomorrow";
  treasuryOpeningBalanceBaht: number;
};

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
  "promptPayId",
  "promptPayRecipientName",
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

/** Cohort settings only. System settings live at /admin/system/settings. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  // Authorize before parsing, so unauthenticated callers learn nothing from validation errors.
  let admin;
  let cohort;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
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
      { error: "การตั้งค่าระบบต้องจัดการที่หน้าตั้งค่าระบบ" },
      { status: 400 }
    );
  }
  if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "ข้อมูลการตั้งค่าไม่ถูกต้อง" }, { status: 400 });
  }
  const body = rawBody as Partial<SettingsPayload>;
  if (Object.keys(rawBody).some((key) => !COHORT_SETTINGS_FIELDS.has(key))) {
    return NextResponse.json({ error: "ข้อมูลการตั้งค่าไม่ถูกต้อง" }, { status: 400 });
  }

  const stringFields = [
    "promptPayId",
    "promptPayRecipientName",
    "emailTemplateSubject",
    "emailTemplateBody",
    "defaultCycleSendTime",
    "defaultUrgentDueBehavior",
  ] as const;
  const booleanFields = [
    "includeAdminsInCollections",
    "adminSlipEmailsEnabled",
    "sendCycleNoticesInstantly",
  ] as const;
  if (
    stringFields.some((key) => body[key] !== undefined && typeof body[key] !== "string") ||
    booleanFields.some((key) => body[key] !== undefined && typeof body[key] !== "boolean") ||
    (body.treasuryOpeningBalanceBaht !== undefined && typeof body.treasuryOpeningBalanceBaht !== "number")
  ) {
    return NextResponse.json({ error: "ข้อมูลการตั้งค่าไม่ถูกต้อง" }, { status: 400 });
  }
  if (body.defaultUrgentDueBehavior !== undefined &&
      body.defaultUrgentDueBehavior !== "today" && body.defaultUrgentDueBehavior !== "tomorrow") {
    return NextResponse.json({ error: "วันครบกำหนดเริ่มต้นไม่ถูกต้อง" }, { status: 400 });
  }


  const promptPayResult = validatePromptPayId(body.promptPayId ?? "");
  if (!promptPayResult.valid) {
    return NextResponse.json({ error: promptPayResult.error }, { status: 400 });
  }

  const templateResult = validateEmailTemplate(body.emailTemplateSubject ?? "", body.emailTemplateBody ?? "");
  if (!templateResult.valid) {
    return NextResponse.json(
      { error: templateResult.errors.map(formatEmailTemplateError).join(", ") },
      { status: 400 }
    );
  }

  if (!isTimeOfDay(body.defaultCycleSendTime)) {
    return NextResponse.json({ error: "เวลาส่งรอบเก็บเงินไม่ถูกต้อง (HH:MM)" }, { status: 400 });
  }

  await dbConnect();
  const beforeCohort = await getCohortSettings(groupId);
  const recipientNameResult = normalizePromptPayRecipientName(
    body.promptPayRecipientName ?? beforeCohort.promptPayRecipientName ?? ""
  );
  if (!recipientNameResult.valid) {
    return NextResponse.json({ error: recipientNameResult.error }, { status: 400 });
  }

  const openingBalanceBaht = body.treasuryOpeningBalanceBaht === undefined
    ? satangToBaht(beforeCohort.treasuryOpeningBalanceSatang ?? 0)
    : body.treasuryOpeningBalanceBaht;
  if (!isValidAmountBaht(openingBalanceBaht) || openingBalanceBaht < 0) {
    return NextResponse.json(
      { error: "ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง" },
      { status: 400 }
    );
  }

  const nextCohort = {
    promptPayId: promptPayResult.value,
    promptPayRecipientName: recipientNameResult.value,
    emailTemplateSubject: body.emailTemplateSubject ?? "",
    emailTemplateBody: body.emailTemplateBody ?? "",
    includeAdminsInCollections: body.includeAdminsInCollections ?? Boolean(beforeCohort.includeAdminsInCollections),
    adminSlipEmailsEnabled: body.adminSlipEmailsEnabled ?? Boolean(beforeCohort.adminSlipEmailsEnabled),
    sendCycleNoticesInstantly: body.sendCycleNoticesInstantly ?? beforeCohort.sendCycleNoticesInstantly !== false,
    defaultCycleSendTime: body.defaultCycleSendTime,
    defaultUrgentDueBehavior: body.defaultUrgentDueBehavior ??
      (beforeCohort.defaultUrgentDueBehavior === "tomorrow" ? "tomorrow" : "today"),
    treasuryOpeningBalanceSatang: bahtToSatang(openingBalanceBaht),
  };

  await CohortGroupModel.updateOne(
    { _id: cohort._id },
    { $set: Object.fromEntries(Object.entries(nextCohort).map(([key, value]) => [`settings.${key}`, value])) }
  );

  const cohortFields = (Object.keys(nextCohort) as (keyof typeof nextCohort)[]).filter((key) => {
    return String(beforeCohort[key as keyof typeof beforeCohort] ?? "") !== String(nextCohort[key]);
  });
  if (cohortFields.length > 0) {
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "settings",
      action: "updated",
      entityType: "CohortGroup",
      entityId: cohort._id,
      metadata: { changedFields: cohortFields },
    });
  }
  if (beforeCohort.promptPayId !== nextCohort.promptPayId) {
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "settings",
      action: "promptpay_id_changed",
      entityType: "CohortGroup",
      entityId: cohort._id,
      metadata: {
        previous: maskPromptPayId(beforeCohort.promptPayId ?? ""),
        next: maskPromptPayId(nextCohort.promptPayId),
      },
    });
  }

  return NextResponse.json({ ok: true });
}
