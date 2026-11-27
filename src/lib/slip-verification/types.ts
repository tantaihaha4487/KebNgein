export const SLIP_VERIFY_PROVIDERS = [
  "none",
  "slipok",
  "easyslip",
  "thunder",
  "custom",
] as const;

export type SlipVerificationProviderId = (typeof SLIP_VERIFY_PROVIDERS)[number];

export const SLIP_VERIFY_POLICIES = [
  "assist_fail_open",
  "advisory_only",
  "strict_fail_closed",
] as const;

export type SlipVerificationPolicy = (typeof SLIP_VERIFY_POLICIES)[number];

export type SlipVerificationStatus =
  | "verified"
  | "mismatch"
  | "not_found"
  | "skipped"
  | "error";

export type ReceiverMatchStatus = "matched" | "mismatch" | "unknown";

export type SlipVerificationInput = {
  qrRawPayload: string;
  qrSendingBank: string;
  qrTransRef: string;
  expectedAmountSatang: number;
  expectedPromptPayId: string;
  expectedRecipientName: string;
  imageBuffer?: Buffer;
  mimeType?: string;
};

export type SlipVerificationResult = {
  provider: SlipVerificationProviderId;
  status: SlipVerificationStatus;
  verifiedAmountSatang: number | null;
  verifiedAt: Date | null;
  transTimestamp: Date | null;
  receiverMatched: ReceiverMatchStatus | null;
  amountMatched: boolean | null;
  mismatchReasons: string[];
  providerRef: string | null;
  errorMessage: string | null;
};

export type ResolvedSlipApiConfig = {
  enabled: boolean;
  provider: SlipVerificationProviderId;
  policy: SlipVerificationPolicy;
  autoApproveExactMatch: boolean;
  timeoutMs: number;
  branchId: string;
  customUrl: string;
  customAuthHeader: string;
  apiKey: string | null;
  source: "database" | "env" | "none";
};

export type SlipVerificationProvider = {
  readonly id: SlipVerificationProviderId;
  verify(input: SlipVerificationInput, config: ResolvedSlipApiConfig): Promise<SlipVerificationResult>;
};

export const PROVIDER_META: Record<
  SlipVerificationProviderId,
  { label: string; description: string; requiresBranchId?: boolean; requiresCustomUrl?: boolean; requiresApiKey: boolean }
> = {
  none: {
    label: "ไม่ใช้ API ภายนอก (BOT Mini-QR เท่านั้น)",
    description: "ใช้ระบบถอดรหัส BOT Mini-QR และเช็กเลขธุรกรรมซ้ำข้ามรุ่นภายในระบบอย่างเดียว",
    requiresApiKey: false,
  },
  slipok: {
    label: "SlipOK",
    description: "ตรวจสอบยอดเงินและบัญชีผู้รับผ่าน SlipOK API (ต้องใช้ Branch ID และ API Key)",
    requiresBranchId: true,
    requiresApiKey: true,
  },
  easyslip: {
    label: "EasySlip",
    description: "ตรวจสอบสลิปผ่าน EasySlip API ด้วย QR Payload (ต้องใช้ Access Token)",
    requiresApiKey: true,
  },
  thunder: {
    label: "Thunder Solution",
    description: "ตรวจสอบสลิปผ่าน Thunder API ด้วย QR Payload (ต้องใช้ API Key)",
    requiresApiKey: true,
  },
  custom: {
    label: "Custom REST API",
    description: "เชื่อมต่อกับ API ตรวจสลิปของคุณเองหรือผู้ให้บริการรายอื่นผ่าน HTTP POST JSON",
    requiresCustomUrl: true,
    requiresApiKey: false,
  },
};

export const POLICY_META: Record<
  SlipVerificationPolicy,
  { label: string; description: string }
> = {
  assist_fail_open: {
    label: "ช่วยแอดมินตรวจ + ยืดหยุ่นเมื่อ API ขัดข้อง (แนะนำ)",
    description: "บล็อกทันทีหาก API ยืนยันว่าไม่พบสลิปในธนาคาร แต่หาก API ล่มหรือโควตาหมดจะส่งเข้าคิวให้แอดมินตรวจแทน",
  },
  advisory_only: {
    label: "แสดงผลประกอบการตรวจเท่านั้น (Advisory)",
    description: "ไม่บล็อกและไม่อนุมัติอัตโนมัติ เก็บผลจาก API ไว้ให้แอดมินดูประกอบการตัดสินใจทุกใบ",
  },
  strict_fail_closed: {
    label: "เข้มงวดสูงสุด (Strict Fail-Closed)",
    description: "ต้องผ่านการตรวจจาก API และยอด/ผู้รับต้องไม่ขัดแย้งเท่านั้น หาก API ล่มหรือข้อมูลไม่ตรงจะไม่อนุญาตให้ส่งสลิป",
  },
};
