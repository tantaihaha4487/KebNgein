import { NextResponse } from "next/server";
import { apiAdminSystemSlipVerificationRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";
import { authorizeSystemSuperAdmin } from "@/app/api/admin/system/route-helpers";
import { requireSuperAdmin } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit/log";
import { dbConnect } from "@/lib/db/connect";
import { APP_SETTINGS_ID, AppSettingsModel } from "@/lib/db/models";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { getSettings } from "@/lib/settings/get-settings";
import {
  encryptSlipApiSecret,
  isSlipApiEncryptionKeyConfigured,
  maskSlipApiSecret,
} from "@/lib/slip-verification/crypto";
import {
  canReuseSavedCredential,
  extractUrlOrigin,
  resolveSavedCredentialProvider,
  toPublicSlipVerificationSettings,
} from "@/lib/slip-verification/settings-helpers";
import type { SsrfLookupFn } from "@/lib/slip-verification/ssrf-guard";
import {
  EXTERNAL_SLIP_PROVIDERS,
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
  SLIP_VERIFICATION_TIMEOUT_MAX_MS,
  SLIP_VERIFICATION_TIMEOUT_MIN_MS,
  type ExternalSlipProvider,
} from "@/lib/slip-verification/types";

const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export type SlipVerificationSettingsDeps = {
  authorize?: typeof requireSuperAdmin;
  lookup?: SsrfLookupFn;
};

export function createSlipVerificationSettingsGet(deps: SlipVerificationSettingsDeps = {}) {
  return async function GET(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;
    const { response } = await authorizeSystemSuperAdmin(deps.authorize ?? requireSuperAdmin);
    if (response) return response;

    const settings = await getSettings();
    return NextResponse.json(toPublicSlipVerificationSettings(settings));
  };
}

export function createSlipVerificationSettingsPatch(deps: SlipVerificationSettingsDeps = {}) {
  return async function PATCH(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;
    const { admin, response } = await authorizeSystemSuperAdmin(deps.authorize ?? requireSuperAdmin);
    if (response) return response;

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const body = bodyRead.value as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: messages.invalidInput }, { status: 400 });
    }

    const providerRaw = body.provider;
    if (typeof providerRaw !== "string" || !(EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(providerRaw)) {
      return NextResponse.json({ error: messages.invalidProvider }, { status: 400 });
    }
    const provider = providerRaw as ExternalSlipProvider;

    // Keep Custom disabled until outbound destination enforcement is in place.
    if (provider === "custom") {
      return NextResponse.json({ error: messages.customDisabled }, { status: 400 });
    }

    const timeoutRaw =
      body.timeoutMs === undefined ? SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS : body.timeoutMs;
    if (
      typeof timeoutRaw !== "number" ||
      !Number.isInteger(timeoutRaw) ||
      timeoutRaw < SLIP_VERIFICATION_TIMEOUT_MIN_MS ||
      timeoutRaw > SLIP_VERIFICATION_TIMEOUT_MAX_MS
    ) {
      return NextResponse.json({ error: messages.invalidTimeout }, { status: 400 });
    }

    if (
      (body.apiKey !== undefined && typeof body.apiKey !== "string") ||
      (body.clearApiKey !== undefined && typeof body.clearApiKey !== "boolean") ||
      (body.slipOkBranchId !== undefined && typeof body.slipOkBranchId !== "string") ||
      (body.customEndpointUrl !== undefined && typeof body.customEndpointUrl !== "string") ||
      (body.customAuthHeaderName !== undefined && typeof body.customAuthHeaderName !== "string")
    ) {
      return NextResponse.json({ error: messages.invalidInput }, { status: 400 });
    }

    const apiKeyInput = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const clearApiKey = body.clearApiKey === true;
    const slipOkBranchId = typeof body.slipOkBranchId === "string" ? body.slipOkBranchId.trim().slice(0, 100) : "";
    const customEndpointUrl = typeof body.customEndpointUrl === "string" ? body.customEndpointUrl.trim().slice(0, 500) : "";
    const customAuthHeaderName =
      typeof body.customAuthHeaderName === "string" && body.customAuthHeaderName.trim() !== ""
        ? body.customAuthHeaderName.trim().slice(0, 64)
        : "Authorization";

    if (!HTTP_HEADER_NAME_RE.test(customAuthHeaderName)) {
      return NextResponse.json({ error: messages.invalidAuthHeader }, { status: 400 });
    }

    // Fail-closed for secret storage: require SLIP_API_ENCRYPTION_KEY before saving a key or enabling a provider.
    if ((provider !== "none" || apiKeyInput !== "") && !isSlipApiEncryptionKeyConfigured()) {
      return NextResponse.json({ error: messages.encryptionKeyMissing }, { status: 400 });
    }

    if (provider === "slipok" && !slipOkBranchId) {
      return NextResponse.json({ error: messages.branchIdRequired }, { status: 400 });
    }

    await dbConnect();
    const before = await getSettings();
    const prev = before.slipVerification;

    let encryptedApiKey: string | null = prev?.encryptedApiKey ?? null;
    let apiKeyMask: string | null = prev?.apiKeyMask ?? null;
    let credentialProvider: ExternalSlipProvider | null = resolveSavedCredentialProvider(prev);
    let credentialOrigin: string | null = prev?.credentialOrigin ?? extractUrlOrigin(prev?.customEndpointUrl);
    let apiKeyUpdated = false;
    let apiKeyCleared = false;

    if (clearApiKey && apiKeyInput === "") {
      encryptedApiKey = null;
      apiKeyMask = null;
      credentialProvider = null;
      credentialOrigin = null;
      apiKeyCleared = Boolean(prev?.encryptedApiKey);
    } else if (apiKeyInput !== "") {
      encryptedApiKey = encryptSlipApiSecret(apiKeyInput);
      apiKeyMask = maskSlipApiSecret(apiKeyInput);
      credentialProvider = provider === "none" ? null : provider;
      credentialOrigin = null;
      apiKeyUpdated = true;
    } else if (provider !== "none") {
      // Never reuse a credential saved for a different provider or custom origin.
      if (!canReuseSavedCredential(prev, provider, customEndpointUrl)) {
        return NextResponse.json(
          {
            error: prev?.encryptedApiKey
              ? messages.apiKeyRequiredForNewProvider
              : messages.apiKeyRequired,
          },
          { status: 400 },
        );
      }
    }

    if (provider !== "none" && !encryptedApiKey) {
      return NextResponse.json({ error: messages.apiKeyRequired }, { status: 400 });
    }

    const nextSlipVerification = {
      provider,
      encryptedApiKey,
      apiKeyMask,
      credentialProvider,
      credentialOrigin,
      slipOkBranchId,
      customEndpointUrl,
      customAuthHeaderName,
      timeoutMs: timeoutRaw,
    };

    const changedFields: string[] = [];
    if ((prev?.provider ?? "none") !== provider) changedFields.push("provider");
    if ((prev?.slipOkBranchId ?? "") !== slipOkBranchId) changedFields.push("slipOkBranchId");
    if ((prev?.customEndpointUrl ?? "") !== customEndpointUrl) changedFields.push("customEndpointUrl");
    if ((prev?.customAuthHeaderName ?? "Authorization") !== customAuthHeaderName) changedFields.push("customAuthHeaderName");
    if ((prev?.timeoutMs ?? SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS) !== timeoutRaw) changedFields.push("timeoutMs");
    if (apiKeyUpdated) changedFields.push("apiKey");
    if (apiKeyCleared) changedFields.push("apiKeyCleared");

    const updated = await AppSettingsModel.findOneAndUpdate(
      { _id: APP_SETTINGS_ID },
      { $set: { slipVerification: nextSlipVerification, updatedBy: admin.id } },
      { returnDocument: "after", upsert: true },
    ).lean();

    if (changedFields.length > 0) {
      await writeAuditLog({
        actorUserId: admin.id,
        actorEmail: admin.email ?? "",
        groupId: null,
        category: "settings",
        action: "slip_verification_updated",
        entityType: "AppSettings",
        entityId: APP_SETTINGS_ID,
        metadata: {
          provider,
          changedFields,
          apiKeyUpdated,
          apiKeyCleared,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      settings: toPublicSlipVerificationSettings(updated ?? { slipVerification: nextSlipVerification }),
    });
  };
}
