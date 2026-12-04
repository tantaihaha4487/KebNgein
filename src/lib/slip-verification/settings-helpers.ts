import { apiAdminSystemSlipVerificationRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";
import type { AppSettingsDoc } from "@/lib/db/models";
import { isSlipApiEncryptionKeyConfigured } from "./crypto";
import type { SsrfFailureCode } from "./ssrf-guard";
import {
  EXTERNAL_SLIP_PROVIDERS,
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
  SLIP_VERIFICATION_TIMEOUT_MAX_MS,
  SLIP_VERIFICATION_TIMEOUT_MIN_MS,
  type ExternalSlipProvider,
  type PublicSlipVerificationSettings,
} from "./types";

export function extractUrlOrigin(rawUrl?: string | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl.trim()).origin.toLowerCase();
  } catch {
    return null;
  }
}

export type CredentialScopeRecord = {
  provider?: string | null;
  encryptedApiKey?: string | null;
  credentialProvider?: string | null;
  credentialOrigin?: string | null;
  customEndpointUrl?: string | null;
};

export function resolveSavedCredentialProvider(
  record: CredentialScopeRecord | null | undefined,
): ExternalSlipProvider | null {
  if (!record?.encryptedApiKey) return null;
  const raw = record.credentialProvider ?? record.provider ?? null;
  if (raw && (EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(raw) && raw !== "none") {
    return raw as ExternalSlipProvider;
  }
  return null;
}

/**
 * Saved API credentials are scoped strictly to the provider (and origin for custom endpoints)
 * they were originally saved for. Changing provider or origin must require a fresh key.
 */
export function canReuseSavedCredential(
  record: CredentialScopeRecord | null | undefined,
  nextProvider: ExternalSlipProvider,
  nextCustomEndpointUrl?: string | null,
): boolean {
  if (!record?.encryptedApiKey) return false;
  if (nextProvider === "none") return false;
  const savedProvider = resolveSavedCredentialProvider(record);
  if (!savedProvider || savedProvider !== nextProvider) return false;
  if (nextProvider === "custom") {
    const savedOrigin = record.credentialOrigin ?? extractUrlOrigin(record.customEndpointUrl);
    const nextOrigin = extractUrlOrigin(nextCustomEndpointUrl);
    return savedOrigin !== null && nextOrigin !== null && savedOrigin === nextOrigin;
  }
  return true;
}

export function toPublicSlipVerificationSettings(
  settings: Pick<AppSettingsDoc, "slipVerification">,
): PublicSlipVerificationSettings {
  const cfg = settings.slipVerification;
  const provider: ExternalSlipProvider =
    cfg?.provider && (EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(cfg.provider)
      ? (cfg.provider as ExternalSlipProvider)
      : "none";

  const timeoutRaw = cfg?.timeoutMs;
  const timeoutMs =
    typeof timeoutRaw === "number" &&
    Number.isFinite(timeoutRaw) &&
    timeoutRaw >= SLIP_VERIFICATION_TIMEOUT_MIN_MS &&
    timeoutRaw <= SLIP_VERIFICATION_TIMEOUT_MAX_MS
      ? Math.round(timeoutRaw)
      : SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS;

  return {
    provider,
    hasApiKey: Boolean(cfg?.encryptedApiKey),
    apiKeyMask: cfg?.apiKeyMask ?? null,
    credentialProvider: resolveSavedCredentialProvider(cfg),
    slipOkBranchId: cfg?.slipOkBranchId ?? "",
    customEndpointUrl: cfg?.customEndpointUrl ?? "",
    customAuthHeaderName: cfg?.customAuthHeaderName || "Authorization",
    timeoutMs,
    encryptionKeyConfigured: isSlipApiEncryptionKeyConfigured(),
  };
}

export function mapSsrfCodeToThaiMessage(code: SsrfFailureCode): string {
  switch (code) {
    case "https_required":
      return messages.ssrfHttpsRequired;
    case "credentials_forbidden":
      return messages.ssrfCredentialsForbidden;
    case "forbidden_host":
      return messages.ssrfForbiddenHost;
    case "private_ip":
      return messages.ssrfPrivateIp;
    case "dns_failed":
      return messages.ssrfDnsFailed;
    case "invalid_url":
    default:
      return messages.ssrfInvalidUrl;
  }
}
