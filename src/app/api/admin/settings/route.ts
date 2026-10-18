import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { validatePromptPayId, maskPromptPayId } from "@/lib/validation/promptpay-id";
import { validateEmailTemplate, formatEmailTemplateError } from "@/lib/email/template";
import { getSettings } from "@/lib/settings/get-settings";
import { bahtToSatang, isValidAmountBaht, satangToBaht } from "@/lib/validation/amount";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

type SettingsPayload = {
  promptPayId: string;
  emailTemplateSubject: string;
  emailTemplateBody: string;
  includeAdminsInCollections: boolean;
  adminSlipEmailsEnabled: boolean;
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  autoCyclesEnabled: boolean;
  sendCycleNoticesInstantly: boolean;
  defaultCycleSendTime: string;
  appDisplayName: string;
  treasuryOpeningBalanceBaht: number;
};

function isTimeOfDay(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as Partial<SettingsPayload>;

  const stringFields = ["promptPayId", "emailTemplateSubject", "emailTemplateBody", "defaultCycleSendTime", "appDisplayName"] as const;
  const booleanFields = ["includeAdminsInCollections", "adminSlipEmailsEnabled", "emailSendingEnabled", "ocrEnabled", "autoCyclesEnabled", "sendCycleNoticesInstantly"] as const;
  if (stringFields.some((key) => body[key] !== undefined && typeof body[key] !== "string") ||
      booleanFields.some((key) => body[key] !== undefined && typeof body[key] !== "boolean") ||
      (body.treasuryOpeningBalanceBaht !== undefined && typeof body.treasuryOpeningBalanceBaht !== "number")) {
    return NextResponse.json({ error: "ข้อมูลการตั้งค่าไม่ถูกต้อง" }, { status: 400 });
  }

  const promptPayResult = validatePromptPayId(body.promptPayId ?? "");
  if (!promptPayResult.valid) {
    return NextResponse.json({ error: promptPayResult.error }, { status: 400 });
  }

  const templateResult = validateEmailTemplate(
    body.emailTemplateSubject ?? "",
    body.emailTemplateBody ?? ""
  );
  if (!templateResult.valid) {
    return NextResponse.json(
      { error: templateResult.errors.map(formatEmailTemplateError).join(", ") },
      { status: 400 }
    );
  }

  if (!isTimeOfDay(body.defaultCycleSendTime)) {
    return NextResponse.json({ error: "เวลาส่งรอบเก็บเงินไม่ถูกต้อง (HH:MM)" }, { status: 400 });
  }

  const appDisplayName = (body.appDisplayName ?? "").trim();
  if (!appDisplayName) {
    return NextResponse.json({ error: "กรุณาระบุชื่อแอปที่แสดงผล" }, { status: 400 });
  }

  await dbConnect();
  const before = await getSettings();

  const openingBalanceBaht =
    body.treasuryOpeningBalanceBaht === undefined
      ? satangToBaht(before.treasuryOpeningBalanceSatang ?? 0)
      : body.treasuryOpeningBalanceBaht;
  if (!isValidAmountBaht(openingBalanceBaht) || openingBalanceBaht < 0) {
    return NextResponse.json({ error: "ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง" }, { status: 400 });
  }

  const next = {
    promptPayId: promptPayResult.value,
    emailTemplateSubject: body.emailTemplateSubject ?? "",
    emailTemplateBody: body.emailTemplateBody ?? "",
    includeAdminsInCollections: Boolean(body.includeAdminsInCollections),
    adminSlipEmailsEnabled: Boolean(body.adminSlipEmailsEnabled),
    emailSendingEnabled: Boolean(body.emailSendingEnabled),
    ocrEnabled: Boolean(body.ocrEnabled),
    autoCyclesEnabled: Boolean(body.autoCyclesEnabled),
    sendCycleNoticesInstantly: Boolean(body.sendCycleNoticesInstantly),
    defaultCycleSendTime: body.defaultCycleSendTime,
    appDisplayName,
    treasuryOpeningBalanceSatang: bahtToSatang(openingBalanceBaht),
    updatedBy: admin.id,
  };

  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: next },
    { upsert: true, returnDocument: "after" }
  );

  const changedFields = (Object.keys(next) as (keyof typeof next)[]).filter((key) => {
    if (key === "updatedBy") return false;
    return String(before[key as keyof typeof before] ?? "") !== String(next[key]);
  });

  if (changedFields.length > 0) {
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      category: "settings",
      action: "updated",
      entityType: "AppSettings",
      entityId: APP_SETTINGS_ID,
      metadata: { changedFields },
    });
  }

  if (before.promptPayId !== next.promptPayId) {
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      category: "settings",
      action: "promptpay_id_changed",
      entityType: "AppSettings",
      entityId: APP_SETTINGS_ID,
      metadata: {
        previous: maskPromptPayId(before.promptPayId ?? ""),
        next: maskPromptPayId(next.promptPayId),
      },
    });
  }

  return NextResponse.json({ ok: true });
}
