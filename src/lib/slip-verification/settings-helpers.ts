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
