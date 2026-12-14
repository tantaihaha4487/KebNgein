import { apiAdminSystemSettingsRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { dbConnect } from "@/lib/db/connect";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { writeAuditLog } from "@/lib/audit/log";
import { validateSupportContact } from "@/lib/settings/support-contact";
import { authorizeSystemSuperAdmin } from "../route-helpers";

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const settings = await getSettings();
  return NextResponse.json({
    studentReviewEmailsEnabled: settings.studentReviewEmailsEnabled === true,
    emailSendingEnabled: settings.emailSendingEnabled,
    ocrEnabled: settings.ocrEnabled,
    automaticCyclesEnabled: settings.automaticCyclesEnabled,
    billRetroactivelyOnMemberLink: settings.billRetroactivelyOnMemberLink === true,
    appDisplayName: settings.appDisplayName,
    supportContact: settings.supportContact ?? "",
  });
}

export async function PATCH(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as Record<string, unknown>;
  const booleans = ["emailSendingEnabled", "studentReviewEmailsEnabled", "ocrEnabled", "automaticCyclesEnabled", "billRetroactivelyOnMemberLink"] as const;
  if (booleans.some((key) => body[key] !== undefined && typeof body[key] !== "boolean") ||
      (body.appDisplayName !== undefined && typeof body.appDisplayName !== "string") ||
      (body.supportContact !== undefined && typeof body.supportContact !== "string")) {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }
  const updates: Record<string, unknown> = {};
  for (const key of booleans) if (typeof body[key] === "boolean") updates[key] = body[key];
  if (typeof body.appDisplayName === "string") {
    const name = body.appDisplayName.trim();
    if (!name || name.length > 60) return NextResponse.json({ error: messages.error2 }, { status: 400 });
    updates.appDisplayName = name;
  }
  if (typeof body.supportContact === "string") {
    const contactError = validateSupportContact(body.supportContact);
    if (contactError) return NextResponse.json({ error: contactError }, { status: 400 });
    updates.supportContact = body.supportContact.trim();
  }
  if (Object.keys(updates).length === 0) return NextResponse.json({ error: messages.emptyError }, { status: 400 });
  await dbConnect();
  const before = await getSettings();
  const changedFields = Object.keys(updates).filter((key) => String(before[key as keyof typeof before] ?? "") !== String(updates[key]));
  if (changedFields.length === 0) return NextResponse.json({ ok: true });
  await AppSettingsModel.findOneAndUpdate({ _id: APP_SETTINGS_ID }, { $set: { ...updates, updatedBy: admin.id } }, { returnDocument: "after" });
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: null,
    category: "settings",
    action: "updated",
    entityType: "AppSettings",
    entityId: APP_SETTINGS_ID,
    metadata: { changedFields },
  });
  return NextResponse.json({ ok: true });
}
