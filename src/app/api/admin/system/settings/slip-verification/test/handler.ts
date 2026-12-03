import { NextResponse } from "next/server";
import { formatMessage } from "@/i18n/format-message";
import { apiAdminSystemSlipVerificationRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";
import { authorizeSystemSuperAdmin } from "@/app/api/admin/system/route-helpers";
import { requireSuperAdmin } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit/log";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { getSettings } from "@/lib/settings/get-settings";
import { decryptSlipApiSecret } from "@/lib/slip-verification/crypto";
import { testExternalSlipProvider } from "@/lib/slip-verification/providers";
import { mapSsrfCodeToThaiMessage } from "@/lib/slip-verification/settings-helpers";
import { validateExternalEndpointUrl, type SsrfLookupFn } from "@/lib/slip-verification/ssrf-guard";
import {
  EXTERNAL_SLIP_PROVIDERS,
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
  SLIP_VERIFICATION_TIMEOUT_MAX_MS,
  SLIP_VERIFICATION_TIMEOUT_MIN_MS,
  type ActiveExternalSlipProvider,
  type ExternalSlipProvider,
} from "@/lib/slip-verification/types";

export type SlipVerificationTestDeps = {
  authorize?: typeof requireSuperAdmin;
  fetchImpl?: typeof fetch;
  lookup?: SsrfLookupFn;
};

function mapTestFailureMessage(errorCode?: string, statusCode?: number): string {
  switch (errorCode) {
    case "timeout":
      return messages.testTimeout;
    case "redirect_blocked":
      return messages.testRedirectBlocked;
    case "missing_branch_id":
      return messages.branchIdRequired;
    case "https_required":
    case "credentials_forbidden":
    case "forbidden_host":
    case "private_ip":
    case "dns_failed":
    case "invalid_url":
      return mapSsrfCodeToThaiMessage(errorCode);
    case "network_error":
      return messages.testFailedNetwork;
    default:
      return statusCode
        ? formatMessage(messages.testFailedHttp, { statusCode: String(statusCode) })
        : messages.testFailedNetwork;
  }
}

export function createSlipVerificationTestPost(deps: SlipVerificationTestDeps = {}) {
  return async function POST(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;
    const { admin, response } = await authorizeSystemSuperAdmin(deps.authorize ?? requireSuperAdmin);
    if (response) return response;

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const body = (bodyRead.value ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: messages.invalidInput }, { status: 400 });
    }

    const saved = await getSettings();
    const savedCfg = saved.slipVerification;

    const providerRaw =
      typeof body.provider === "string" ? body.provider : savedCfg?.provider ?? "none";
    if (!(EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(providerRaw)) {
      return NextResponse.json({ error: messages.invalidProvider }, { status: 400 });
    }
    const provider = providerRaw as ExternalSlipProvider;
    if (provider === "none") {
      return NextResponse.json({ error: messages.testProviderDisabled }, { status: 400 });
    }

    const slipOkBranchId =
      typeof body.slipOkBranchId === "string"
        ? body.slipOkBranchId.trim()
        : savedCfg?.slipOkBranchId ?? "";
    const customEndpointUrl =
      typeof body.customEndpointUrl === "string"
        ? body.customEndpointUrl.trim()
        : savedCfg?.customEndpointUrl ?? "";
    const customAuthHeaderName =
      typeof body.customAuthHeaderName === "string" && body.customAuthHeaderName.trim() !== ""
        ? body.customAuthHeaderName.trim()
        : savedCfg?.customAuthHeaderName ?? "Authorization";
    const timeoutRaw =
      typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
        ? body.timeoutMs
        : savedCfg?.timeoutMs ?? SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS;
    const timeoutMs = Math.min(
      SLIP_VERIFICATION_TIMEOUT_MAX_MS,
      Math.max(SLIP_VERIFICATION_TIMEOUT_MIN_MS, Math.round(timeoutRaw)),
    );

    const draftApiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const clearApiKey = body.clearApiKey === true;
    let apiKey = draftApiKey;

    if (!apiKey && !clearApiKey && savedCfg?.encryptedApiKey) {
      try {
        apiKey = decryptSlipApiSecret(savedCfg.encryptedApiKey);
      } catch {
        return NextResponse.json({ error: messages.encryptionKeyMissing }, { status: 400 });
      }
    }

    if (provider === "slipok" && !slipOkBranchId) {
      return NextResponse.json({ error: messages.branchIdRequired }, { status: 400 });
    }
    if (provider !== "custom" && !apiKey) {
      return NextResponse.json({ error: messages.apiKeyRequired }, { status: 400 });
    }
    if (provider === "custom") {
      const ssrf = await validateExternalEndpointUrl(customEndpointUrl, { lookup: deps.lookup });
      if (!ssrf.ok) {
        return NextResponse.json({ error: mapSsrfCodeToThaiMessage(ssrf.code) }, { status: 400 });
      }
    }

    const result = await testExternalSlipProvider(
      {
        provider: provider as ActiveExternalSlipProvider,
        apiKey,
        slipOkBranchId,
        customEndpointUrl,
        customAuthHeaderName,
        timeoutMs,
      },
      {
        fetchImpl: deps.fetchImpl,
        validateUrl: (rawUrl) => validateExternalEndpointUrl(rawUrl, { lookup: deps.lookup }),
      },
    );

    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId: null,
      category: "settings",
      action: "slip_verification_tested",
      entityType: "AppSettings",
      entityId: saved._id,
      metadata: {
        provider,
        ok: result.ok,
        statusCode: result.statusCode ?? null,
        errorCode: result.errorCode ?? null,
      },
    });

    return NextResponse.json({
      ok: result.ok,
      statusCode: result.statusCode ?? null,
      message: result.ok
        ? messages.testSuccess
        : mapTestFailureMessage(result.errorCode, result.statusCode),
    });
  };
}
