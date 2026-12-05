export const EXTERNAL_SLIP_PROVIDERS = [
  "none",
  "slipok",
  "easyslip",
  "thunder",
  "custom",
] as const;

export const SUPPORTED_ACTIVE_SLIP_PROVIDERS = [
  "slipok",
  "easyslip",
  "thunder",
] as const;

export type ExternalSlipProvider = (typeof EXTERNAL_SLIP_PROVIDERS)[number];
export type ActiveExternalSlipProvider = Exclude<ExternalSlipProvider, "none">;

export const EXTERNAL_VERIFICATION_STATUSES = [
  "pending",
  "verified_match",
  "verified_inconclusive",
  "verified_mismatch",
  "qr_unreadable",
  "api_error",
  "timeout",
  "quota_exceeded",
  "not_found",
] as const;

export type ExternalVerificationStatus = (typeof EXTERNAL_VERIFICATION_STATUSES)[number];

export const FIELD_MATCH_STATUSES = ["match", "mismatch", "unavailable"] as const;
export type FieldMatchStatus = (typeof FIELD_MATCH_STATUSES)[number];

export const SLIP_VERIFICATION_TIMEOUT_MIN_MS = 2000;
export const SLIP_VERIFICATION_TIMEOUT_MAX_MS = 10000;
export const SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS = 5000;

export type ExternalSlipVerificationData = {
  provider: ActiveExternalSlipProvider;
  status: ExternalVerificationStatus;
  checkedAt: string | Date;
  verifiedAmountSatang: number | null;
  receiverName: string | null;
  receiverAccount: string | null;
  senderName: string | null;
  sendingBank: string | null;
  receivingBank: string | null;
  transRef: string | null;
  transDateTime: string | Date | null;
  amountMatch: FieldMatchStatus;
  receiverMatch: FieldMatchStatus;
  errorCode: string | null;
  errorMessage: string | null;
};

export type PublicSlipVerificationSettings = {
  provider: ExternalSlipProvider;
  hasApiKey: boolean;
  apiKeyMask: string | null;
  credentialProvider: ExternalSlipProvider | null;
  slipOkBranchId: string;
  customEndpointUrl: string;
  customAuthHeaderName: string;
  timeoutMs: number;
  encryptionKeyConfigured: boolean;
};
