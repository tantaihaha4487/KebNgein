import type { SlipTransaction } from "@/lib/billing/slip-transaction";
import {
  compareVerifiedAmount,
  compareVerifiedReceiver,
  deriveVerificationStatus,
  type ExpectedReceiverSettings,
} from "./compare";
import { decryptSlipApiSecret } from "./crypto";
import { callExternalSlipProvider, type ProviderDeps } from "./providers";
import { canReuseSavedCredential } from "./settings-helpers";
import {
  EXTERNAL_SLIP_PROVIDERS,
  type ActiveExternalSlipProvider,
  type ExternalSlipProvider,
  type ExternalSlipVerificationData,
} from "./types";

export type StoredSlipVerificationConfig = {
  provider?: string | null;
  encryptedApiKey?: string | null;
  credentialProvider?: string | null;
  credentialOrigin?: string | null;
  slipOkBranchId?: string | null;
  customEndpointUrl?: string | null;
  customAuthHeaderName?: string | null;
  timeoutMs?: number | null;
};

function isActiveProvider(value: unknown): value is ActiveExternalSlipProvider {
  return (
    typeof value === "string" &&
    value !== "none" &&
    (EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(value)
  );
}

export function normalizeConfiguredProvider(value: unknown): ExternalSlipProvider {
  if (typeof value === "string" && (EXTERNAL_SLIP_PROVIDERS as readonly string[]).includes(value)) {
    return value as ExternalSlipProvider;
  }
  return "none";
}

function buildFailedResult(
  provider: ActiveExternalSlipProvider,
  status: ExternalSlipVerificationData["status"],
  errorCode: string,
  errorMessage: string,
): ExternalSlipVerificationData {
  return {
    provider,
    status,
    checkedAt: new Date(),
    verifiedAmountSatang: null,
    receiverName: null,
    receiverAccount: null,
    senderName: null,
    sendingBank: null,
    receivingBank: null,
    transRef: null,
    transDateTime: null,
    amountMatch: "unavailable",
    receiverMatch: "unavailable",
    errorCode,
    errorMessage,
  };
}

export async function verifySlipExternally(input: {
  settings: StoredSlipVerificationConfig | null | undefined;
  rawQrPayload: string | null | undefined;
  qrTransaction: SlipTransaction | null;
  expectedAmountSatang: number;
  cohortSettings: ExpectedReceiverSettings | null | undefined;
  deps?: ProviderDeps;
}): Promise<ExternalSlipVerificationData | null> {
  const providerRaw = input.settings?.provider;
  if (!isActiveProvider(providerRaw)) {
    return null;
  }

  const provider = providerRaw;
  if (provider === "custom") {
    return buildFailedResult(
      provider,
      "api_error",
      "custom_disabled",
      "Custom endpoint is temporarily disabled",
    );
  }

  if (!input.rawQrPayload) {
    return buildFailedResult(
      provider,
      "qr_unreadable",
      "qr_unreadable",
      "Could not decode QR payload from slip image",
    );
  }

  const encryptedApiKey = input.settings?.encryptedApiKey;
  if (!encryptedApiKey) {
    return buildFailedResult(
      provider,
      "api_error",
      "missing_api_key",
      "External API key is not configured",
    );
  }

  if (!canReuseSavedCredential(input.settings, provider, input.settings?.customEndpointUrl)) {
    return buildFailedResult(
      provider,
      "api_error",
      "credential_scope_mismatch",
      "External API key does not match the configured provider",
    );
  }

  let apiKey = "";
  try {
    apiKey = decryptSlipApiSecret(encryptedApiKey);
  } catch {
    return buildFailedResult(
      provider,
      "api_error",
      "secret_unavailable",
      "External API secret could not be decrypted",
    );
  }

  try {
    const result = await callExternalSlipProvider(
      {
        provider,
        apiKey,
        slipOkBranchId: input.settings?.slipOkBranchId ?? "",
        customEndpointUrl: input.settings?.customEndpointUrl ?? "",
        customAuthHeaderName: input.settings?.customAuthHeaderName ?? "Authorization",
        timeoutMs: input.settings?.timeoutMs ?? undefined,
      },
      input.rawQrPayload,
      input.qrTransaction,
      input.deps,
    );

    if (!result.ok) {
      return buildFailedResult(provider, result.failureStatus, result.errorCode, result.errorMessage);
    }

    const amountMatch = compareVerifiedAmount(
      result.data.verifiedAmountSatang,
      input.expectedAmountSatang,
    );
    const receiverMatch = compareVerifiedReceiver(
      {
        receiverAccount: result.data.receiverAccount,
        receiverName: result.data.receiverName,
      },
      input.cohortSettings ?? {},
    );
    const status = deriveVerificationStatus(amountMatch, receiverMatch);

    return {
      provider,
      status,
      checkedAt: new Date(),
      verifiedAmountSatang: result.data.verifiedAmountSatang,
      receiverName: result.data.receiverName,
      receiverAccount: result.data.receiverAccount,
      senderName: result.data.senderName,
      sendingBank: result.data.sendingBank,
      receivingBank: result.data.receivingBank,
      transRef: result.data.transRef,
      transDateTime: result.data.transDateTime,
      amountMatch,
      receiverMatch,
      errorCode: null,
      errorMessage: null,
    };
  } catch {
    return buildFailedResult(
      provider,
      "api_error",
      "unexpected_error",
      "Unexpected error during external verification",
    );
  }
}
