import { NextResponse } from "next/server";
import { z } from "zod";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { dbConnect } from "@/lib/db/connect";
import { APP_SETTINGS_ID, AppSettingsModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { encryptSecret, maskSecretLast4 } from "@/lib/security/secret-box";
import { getPublicSlipApiSettings } from "@/lib/slip-verification/config";
import { validateExternalApiUrl } from "@/lib/slip-verification/ssrf-guard";
import { SLIP_VERIFY_POLICIES, SLIP_VERIFY_PROVIDERS } from "@/lib/slip-verification/types";
import { authorizeSystemSuperAdmin } from "../route-helpers";

const patchSlipApiSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(SLIP_VERIFY_PROVIDERS),
  policy: z.enum(SLIP_VERIFY_POLICIES),
  autoApproveExactMatch: z.boolean(),
  timeoutMs: z.number().int().min(1000).max(20000),
  branchId: z.string().trim().max(120).optional().default(""),
  customUrl: z.string().trim().max(500).optional().default(""),
  customAuthHeader: z.string().trim().max(80).optional().default("Authorization"),
  apiKey: z.string().trim().max(500).optional(),
  clearApiKey: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;

  const settings = await getPublicSlipApiSettings();
  return NextResponse.json(settings);
}

export async function PATCH(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;

  const parsed = patchSlipApiSchema.safeParse(bodyRead.value);
  if (!parsed.success) {
    return NextResponse.json({ error: "ข้อมูลการตั้งค่า API ตรวจสลิปไม่ถูกต้อง" }, { status: 400 });
  }
  const input = parsed.data;

  if (input.provider === "custom" && (input.enabled || input.customUrl !== "")) {
    const urlCheck = validateExternalApiUrl(input.customUrl);
    if (!urlCheck.ok) {
      return NextResponse.json({ error: urlCheck.error }, { status: 400 });
    }
  }

  if (input.customAuthHeader && !/^[A-Za-z0-9-]+$/.test(input.customAuthHeader)) {
    return NextResponse.json({ error: "ชื่อ HTTP Header ไม่ถูกต้อง" }, { status: 400 });
  }

  await dbConnect();
  const existing = await AppSettingsModel.findOne({ _id: APP_SETTINGS_ID }).lean();
  const prev = existing?.slipVerification;

  const setUpdates: Record<string, unknown> = {
    "slipVerification.enabled": input.provider === "none" ? false : input.enabled,
    "slipVerification.provider": input.provider,
    "slipVerification.policy": input.policy,
    "slipVerification.autoApproveExactMatch":
      input.provider === "none" || input.policy === "advisory_only"
        ? false
        : input.autoApproveExactMatch,
    "slipVerification.timeoutMs": input.timeoutMs,
    "slipVerification.branchId": input.branchId,
    "slipVerification.customUrl": input.customUrl,
    "slipVerification.customAuthHeader": input.customAuthHeader || "Authorization",
    updatedBy: admin.id,
  };

  let apiKeyChanged = false;
  if (input.clearApiKey) {
    setUpdates["slipVerification.encryptedApiKey"] = null;
    setUpdates["slipVerification.apiKeyLast4"] = "";
    apiKeyChanged = Boolean(prev?.encryptedApiKey);
  } else if (input.apiKey && input.apiKey.length > 0) {
    setUpdates["slipVerification.encryptedApiKey"] = encryptSecret(input.apiKey);
    setUpdates["slipVerification.apiKeyLast4"] = maskSecretLast4(input.apiKey);
    apiKeyChanged = true;
  }

  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: setUpdates },
    { upsert: true, returnDocument: "after" }
  );

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: null,
    category: "settings",
    action: "slip_api_updated",
    entityType: "AppSettings",
    entityId: APP_SETTINGS_ID,
    metadata: {
      enabled: setUpdates["slipVerification.enabled"],
      provider: input.provider,
      policy: input.policy,
      autoApproveExactMatch: setUpdates["slipVerification.autoApproveExactMatch"],
      timeoutMs: input.timeoutMs,
      apiKeyChanged,
      apiKeyCleared: input.clearApiKey,
    },
  });

  const updatedPublic = await getPublicSlipApiSettings();
  return NextResponse.json({ ok: true, settings: updatedPublic });
}
