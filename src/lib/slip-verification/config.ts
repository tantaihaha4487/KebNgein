import { getSettings } from "@/lib/settings/get-settings";
import { decryptSecret, maskSecretLast4 } from "@/lib/security/secret-box";
import {
  SLIP_VERIFY_POLICIES,
  SLIP_VERIFY_PROVIDERS,
  type ResolvedSlipApiConfig,
  type SlipVerificationPolicy,
  type SlipVerificationProviderId,
} from "@/lib/slip-verification/types";

export type PublicSlipApiSettings = {
  enabled: boolean;
  provider: SlipVerificationProviderId;
  policy: SlipVerificationPolicy;
  autoApproveExactMatch: boolean;
  timeoutMs: number;
  branchId: string;
  customUrl: string;
  customAuthHeader: string;
  hasStoredApiKey: boolean;
  apiKeyLast4: string;
  hasEnvFallback: boolean;
  envFallbackProvider: SlipVerificationProviderId | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
};

function envApiKeyFor(provider: SlipVerificationProviderId): string | null {
  switch (provider) {
    case "slipok":
      return process.env.SLIPOK_API_KEY?.trim() || null;
    case "easyslip":
      return process.env.EASYSLIP_ACCESS_TOKEN?.trim() || null;
    case "thunder":
      return process.env.THUNDER_API_KEY?.trim() || null;
    case "custom":
      return process.env.SLIP_VERIFY_CUSTOM_TOKEN?.trim() || null;
    case "none":
    default:
      return null;
  }
}

function envProvider(): SlipVerificationProviderId | null {
  const raw = process.env.SLIP_VERIFY_PROVIDER?.trim().toLowerCase();
  if (!raw) return null;
  return (SLIP_VERIFY_PROVIDERS as readonly string[]).includes(raw)
    ? (raw as SlipVerificationProviderId)
    : null;
}

function parseProvider(value: unknown): SlipVerificationProviderId {
  return typeof value === "string" && (SLIP_VERIFY_PROVIDERS as readonly string[]).includes(value)
    ? (value as SlipVerificationProviderId)
    : "none";
}

function parsePolicy(value: unknown): SlipVerificationPolicy {
  return typeof value === "string" && (SLIP_VERIFY_POLICIES as readonly string[]).includes(value)
    ? (value as SlipVerificationPolicy)
    : "assist_fail_open";
}

export async function getPublicSlipApiSettings(): Promise<PublicSlipApiSettings> {
  const settings = await getSettings();
  const sv = settings.slipVerification;
  const provider = parseProvider(sv?.provider);
  const envFallbackProv = envProvider();
  const hasEnvKey = Boolean(envApiKeyFor(provider !== "none" ? provider : (envFallbackProv ?? "none")));

  return {
    enabled: Boolean(sv?.enabled),
    provider,
    policy: parsePolicy(sv?.policy),
    autoApproveExactMatch: Boolean(sv?.autoApproveExactMatch),
    timeoutMs: typeof sv?.timeoutMs === "number" && sv.timeoutMs >= 1000 ? sv.timeoutMs : 5000,
    branchId: sv?.branchId ?? "",
    customUrl: sv?.customUrl ?? "",
    customAuthHeader: sv?.customAuthHeader ?? "Authorization",
    hasStoredApiKey: Boolean(sv?.encryptedApiKey),
    apiKeyLast4: sv?.apiKeyLast4 ?? "",
    hasEnvFallback: hasEnvKey,
    envFallbackProvider: envFallbackProv && envFallbackProv !== "none" ? envFallbackProv : null,
    lastTestedAt: sv?.lastTestedAt ? new Date(sv.lastTestedAt).toISOString() : null,
    lastTestOk: typeof sv?.lastTestOk === "boolean" ? sv.lastTestOk : null,
    lastTestMessage: sv?.lastTestMessage ?? null,
  };
}

export async function getEffectiveSlipApiConfig(): Promise<ResolvedSlipApiConfig> {
  const settings = await getSettings();
  const sv = settings.slipVerification;

  const dbProvider = parseProvider(sv?.provider);
  const fallbackProv = envProvider();
  const enabled = Boolean(sv?.enabled);
  const provider = enabled && dbProvider !== "none"
    ? dbProvider
    : !enabled && !sv?.provider && fallbackProv && fallbackProv !== "none"
      ? fallbackProv
      : dbProvider;

  const effectiveEnabled = enabled || (!sv?.enabled && !sv?.encryptedApiKey && dbProvider === "none" && Boolean(fallbackProv && fallbackProv !== "none"));
  if (!effectiveEnabled || provider === "none") {
    return {
      enabled: false,
      provider: "none",
      policy: parsePolicy(sv?.policy),
      autoApproveExactMatch: false,
      timeoutMs: 5000,
      branchId: "",
      customUrl: "",
      customAuthHeader: "Authorization",
      apiKey: null,
      source: "none",
    };
  }

  let decryptedKey: string | null = null;
  let source: "database" | "env" | "none" = "none";
  if (sv?.encryptedApiKey) {
    try {
      decryptedKey = decryptSecret(sv.encryptedApiKey);
      source = "database";
    } catch {
      decryptedKey = null;
    }
  }
  if (!decryptedKey) {
    const envKey = envApiKeyFor(provider);
    if (envKey) {
      decryptedKey = envKey;
      source = "env";
    }
  }

  const branchId = (sv?.branchId?.trim() || process.env.SLIPOK_BRANCH_ID?.trim() || "");
  const customUrl = (sv?.customUrl?.trim() || process.env.SLIP_VERIFY_CUSTOM_URL?.trim() || "");
  const customAuthHeader = (sv?.customAuthHeader?.trim() || "Authorization");
  const timeoutMs = typeof sv?.timeoutMs === "number" && sv.timeoutMs >= 1000 && sv.timeoutMs <= 20000
    ? sv.timeoutMs
    : 5000;

  return {
    enabled: true,
    provider,
    policy: parsePolicy(sv?.policy),
    autoApproveExactMatch: Boolean(sv?.autoApproveExactMatch),
    timeoutMs,
    branchId,
    customUrl,
    customAuthHeader,
    apiKey: decryptedKey,
    source: source === "none" && (customUrl || branchId) ? "database" : source,
  };
}

export function previewEnvLast4(provider: SlipVerificationProviderId): string {
  const key = envApiKeyFor(provider);
  return key ? maskSecretLast4(key) : "";
}
