import { bahtToSatang, isValidAmountBaht } from "@/lib/validation/amount";
import type { SlipTransaction } from "@/lib/billing/slip-transaction";
import {
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
  SLIP_VERIFICATION_TIMEOUT_MAX_MS,
  SLIP_VERIFICATION_TIMEOUT_MIN_MS,
  type ActiveExternalSlipProvider,
  type ExternalVerificationStatus,
} from "./types";

const MAX_RESPONSE_BYTES = 262_144;

/**
 * Documented provider endpoints:
 * - SlipOK: https://api.slipok.com/api/line/apikey/{branchId}
 * - EasySlip API v2 (https://document.easyslip.com/en/guide/getting-started):
 *   verify via POST https://api.easyslip.com/v2/verify/bank
 *   info/connection test via GET https://api.easyslip.com/v2/info
 * - Thunder: GET https://api.thunder.in.th/v1/verify & GET https://api.thunder.in.th/v1/me
 */
export const EASYSLIP_API_VERSION = "v2" as const;
export const EASYSLIP_VERIFY_URL = "https://api.easyslip.com/v2/verify/bank";
export const EASYSLIP_INFO_URL = "https://api.easyslip.com/v2/info";
export const THUNDER_VERIFY_URL = "https://api.thunder.in.th/v1/verify";
export const THUNDER_ME_URL = "https://api.thunder.in.th/v1/me";

export type ProviderAdapterConfig = {
  provider: ActiveExternalSlipProvider;
  apiKey: string;
  slipOkBranchId?: string;
  customEndpointUrl?: string;
  customAuthHeaderName?: string;
  timeoutMs?: number;
};

export type ProviderDeps = {
  fetchImpl?: typeof fetch;
};

export type NormalizedProviderSlipData = {
  verifiedAmountSatang: number | null;
  receiverName: string | null;
  receiverAccount: string | null;
  senderName: string | null;
  sendingBank: string | null;
  receivingBank: string | null;
  transRef: string | null;
  transDateTime: Date | null;
};

export type ProviderVerifyResult =
  | { ok: true; data: NormalizedProviderSlipData }
  | {
      ok: false;
      failureStatus: Extract<ExternalVerificationStatus, "api_error" | "timeout" | "quota_exceeded" | "not_found">;
      errorCode: string;
      errorMessage: string;
    };

export type ProviderTestResult = {
  ok: boolean;
  statusCode?: number;
  errorCode?: string;
};

function clampTimeoutMs(raw?: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS;
  }
  return Math.min(SLIP_VERIFICATION_TIMEOUT_MAX_MS, Math.max(SLIP_VERIFICATION_TIMEOUT_MIN_MS, Math.round(raw)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown, maxLen = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function readAmountSatangFromBaht(raw: unknown): number | null {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseFloat(raw) : NaN;
  if (!Number.isFinite(num) || !isValidAmountBaht(num)) return null;
  return bahtToSatang(num);
}

function readDate(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : new Date(ms);
}

function sanitizeErrorMessage(raw: unknown, apiKey: string): string {
  const text = readString(raw, 300) ?? "External verification failed";
  if (!apiKey) return text;
  return text.split(apiKey).join("[REDACTED]");
}

async function readBoundedJson(response: Response): Promise<{ ok: true; json: unknown } | { ok: false; error: string }> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_RESPONSE_BYTES) {
    return { ok: false, error: "Response body exceeds size limit" };
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_RESPONSE_BYTES) {
    return { ok: false, error: "Response body exceeds size limit" };
  }
  try {
    const text = new TextDecoder("utf-8").decode(buffer);
    return { ok: true, json: text ? JSON.parse(text) : {} };
  } catch {
    return { ok: false, error: "Invalid JSON response" };
  }
}

function mapHttpFailure(
  status: number,
  body: Record<string, unknown> | null,
  apiKey: string,
): Extract<ProviderVerifyResult, { ok: false }> {
  const rawMessage = body?.message ?? body?.error ?? `HTTP ${status}`;
  const rawCode = body?.code ?? body?.status ?? `http_${status}`;
  const codeStr = String(rawCode).slice(0, 64);
  const msg = sanitizeErrorMessage(rawMessage, apiKey);

  if (status === 429 || /quota|limit|credit/i.test(msg)) {
    return { ok: false, failureStatus: "quota_exceeded", errorCode: codeStr, errorMessage: msg };
  }
  if (status === 404 || /not\s*found/i.test(msg)) {
    return { ok: false, failureStatus: "not_found", errorCode: codeStr, errorMessage: msg };
  }
  return { ok: false, failureStatus: "api_error", errorCode: codeStr, errorMessage: msg };
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String((error as { name: unknown }).name) : "";
  return name === "TimeoutError" || name === "AbortError";
}

function parseSlipOkSuccess(payload: Record<string, unknown>): ProviderVerifyResult {
  const data = asRecord(payload.data);
  if (!data || payload.success === false || data.success === false) {
    const code = String(payload.code ?? data?.code ?? "slipok_error").slice(0, 64);
    const msg = readString(payload.message ?? data?.message, 300) ?? "SlipOK verification failed";
    if (/quota|credit|limit/i.test(msg)) {
      return { ok: false, failureStatus: "quota_exceeded", errorCode: code, errorMessage: msg };
    }
    if (/not\s*found/i.test(msg) || code === "1012") {
      return { ok: false, failureStatus: "not_found", errorCode: code, errorMessage: msg };
    }
    return { ok: false, failureStatus: "api_error", errorCode: code, errorMessage: msg };
  }

  const sender = asRecord(data.sender);
  const receiver = asRecord(data.receiver);
  const receiverAccountObj = asRecord(receiver?.account);
  const receiverProxyObj = asRecord(receiver?.proxy);

  const transDate = readString(data.transDate, 32);
  const transTime = readString(data.transTime, 32);
  const combinedDateTime =
    readDate(data.transTimestamp) ??
    (transDate && transTime ? readDate(`${transDate}T${transTime}+07:00`) : null);

  return {
    ok: true,
    data: {
      verifiedAmountSatang: readAmountSatangFromBaht(data.amount),
      receiverName: readString(receiver?.displayName) ?? readString(receiver?.name),
      receiverAccount: readString(receiverAccountObj?.value) ?? readString(receiverProxyObj?.value),
      senderName: readString(sender?.displayName) ?? readString(sender?.name),
      sendingBank: readString(data.sendingBank, 64),
      receivingBank: readString(data.receivingBank, 64),
      transRef: readString(data.transRef, 100),
      transDateTime: combinedDateTime,
    },
  };
}

function extractStandardSlipFields(slipObj: Record<string, unknown>, fallbackAmount?: unknown): NormalizedProviderSlipData {
  const amountObj = asRecord(slipObj.amount);
  const verifiedAmountSatang =
    amountObj !== null
      ? readAmountSatangFromBaht(amountObj.amount)
      : readAmountSatangFromBaht(slipObj.amount ?? fallbackAmount);

  const sender = asRecord(slipObj.sender);
  const senderAccount = asRecord(sender?.account);
  const senderNameObj = asRecord(senderAccount?.name);
  const senderBank = asRecord(sender?.bank);

  const receiver = asRecord(slipObj.receiver);
  const receiverAccount = asRecord(receiver?.account);
  const receiverNameObj = asRecord(receiverAccount?.name);
  const receiverBankObj = asRecord(receiverAccount?.bank);
  const receiverProxyObj = asRecord(receiverAccount?.proxy);
  const receiverBank = asRecord(receiver?.bank);

  return {
    verifiedAmountSatang,
    receiverName:
      readString(receiverNameObj?.th) ??
      readString(receiverNameObj?.en) ??
      readString(receiverAccount?.name),
    receiverAccount:
      readString(receiverBankObj?.account) ??
      readString(receiverProxyObj?.account),
    senderName:
      readString(senderNameObj?.th) ??
      readString(senderNameObj?.en) ??
      readString(senderAccount?.name),
    sendingBank: readString(senderBank?.short, 64) ?? readString(senderBank?.name, 64),
    receivingBank: readString(receiverBank?.short, 64) ?? readString(receiverBank?.name, 64),
    transRef: readString(slipObj.transRef, 100),
    transDateTime: readDate(slipObj.date),
  };
}

function parseEasySlipV2Success(payload: Record<string, unknown>, apiKey: string): ProviderVerifyResult {
  const data = asRecord(payload.data);
  if (payload.success === false || !data) {
    const msg = sanitizeErrorMessage(payload.message ?? payload.error, apiKey);
    const code = String(payload.code ?? "easyslip_error").slice(0, 64);
    if (/quota|credit|limit/i.test(msg)) {
      return { ok: false, failureStatus: "quota_exceeded", errorCode: code, errorMessage: msg };
    }
    if (/not\s*found/i.test(msg)) {
      return { ok: false, failureStatus: "not_found", errorCode: code, errorMessage: msg };
    }
    return { ok: false, failureStatus: "api_error", errorCode: code, errorMessage: msg };
  }

  const rawSlip = asRecord(data.rawSlip) ?? data;
  const extracted = extractStandardSlipFields(rawSlip, data.amountInSlip);
  if (extracted.verifiedAmountSatang === null && data.amountInSlip !== undefined) {
    extracted.verifiedAmountSatang = readAmountSatangFromBaht(data.amountInSlip);
  }
  return { ok: true, data: extracted };
}

function parseThunderSuccess(payload: Record<string, unknown>, apiKey: string): ProviderVerifyResult {
  const data = asRecord(payload.data);
  if (!data) {
    return {
      ok: false,
      failureStatus: "api_error",
      errorCode: String(payload.status ?? "provider_error").slice(0, 64),
      errorMessage: sanitizeErrorMessage(payload.message ?? payload.error, apiKey),
    };
  }
  return { ok: true, data: extractStandardSlipFields(data) };
}

export async function callExternalSlipProvider(
  config: ProviderAdapterConfig,
  qrPayload: string,
  _qrTransaction: SlipTransaction | null,
  deps: ProviderDeps = {},
): Promise<ProviderVerifyResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = clampTimeoutMs(config.timeoutMs);
  const signal = AbortSignal.timeout(timeoutMs);

  if (config.provider === "custom") {
    return {
      ok: false,
      failureStatus: "api_error",
      errorCode: "custom_disabled",
      errorMessage: "Custom endpoint is temporarily disabled",
    };
  }

  try {
    let response: Response;
    if (config.provider === "slipok") {
      const branchId = (config.slipOkBranchId ?? "").trim();
      if (!branchId) {
        return {
          ok: false,
          failureStatus: "api_error",
          errorCode: "missing_branch_id",
          errorMessage: "SlipOK Branch ID is not configured",
        };
      }
      response = await fetchImpl(
        `https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-authorization": config.apiKey,
          },
          body: JSON.stringify({ data: qrPayload, log: false }),
          redirect: "manual",
          signal,
        },
      );
    } else if (config.provider === "easyslip") {
      response = await fetchImpl(EASYSLIP_VERIFY_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({ payload: qrPayload }),
        redirect: "manual",
        signal,
      });
    } else {
      response = await fetchImpl(`${THUNDER_VERIFY_URL}?payload=${encodeURIComponent(qrPayload)}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
        redirect: "manual",
        signal,
      });
    }

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        failureStatus: "api_error",
        errorCode: "redirect_blocked",
        errorMessage: "HTTP redirects are blocked for external slip verification",
      };
    }

    const bodyRead = await readBoundedJson(response);
    if (!bodyRead.ok) {
      return {
        ok: false,
        failureStatus: "api_error",
        errorCode: `http_${response.status}`,
        errorMessage: bodyRead.error,
      };
    }

    const bodyRecord = asRecord(bodyRead.json);
    if (!response.ok) {
      return mapHttpFailure(response.status, bodyRecord, config.apiKey);
    }
    if (!bodyRecord) {
      return {
        ok: false,
        failureStatus: "api_error",
        errorCode: "invalid_response",
        errorMessage: "Unexpected response format",
      };
    }

    if (config.provider === "slipok") {
      return parseSlipOkSuccess(bodyRecord);
    }
    if (config.provider === "easyslip") {
      return parseEasySlipV2Success(bodyRecord, config.apiKey);
    }
    return parseThunderSuccess(bodyRecord, config.apiKey);
  } catch (error) {
    if (isTimeoutError(error)) {
      return {
        ok: false,
        failureStatus: "timeout",
        errorCode: "timeout",
        errorMessage: "External verification request timed out",
      };
    }
    return {
      ok: false,
      failureStatus: "api_error",
      errorCode: "network_error",
      errorMessage: sanitizeErrorMessage(
        error instanceof Error ? error.message : "Network error",
        config.apiKey,
      ),
    };
  }
}

export async function testExternalSlipProvider(
  config: ProviderAdapterConfig,
  deps: ProviderDeps = {},
): Promise<ProviderTestResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = clampTimeoutMs(config.timeoutMs);
  const signal = AbortSignal.timeout(timeoutMs);

  if (config.provider === "custom") {
    return { ok: false, errorCode: "custom_disabled" };
  }

  try {
    let response: Response;
    if (config.provider === "slipok") {
      const branchId = (config.slipOkBranchId ?? "").trim();
      if (!branchId) return { ok: false, errorCode: "missing_branch_id" };
      response = await fetchImpl(
        `https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}/quota`,
        {
          method: "GET",
          headers: { "x-authorization": config.apiKey },
          redirect: "manual",
          signal,
        },
      );
    } else if (config.provider === "easyslip") {
      response = await fetchImpl(EASYSLIP_INFO_URL, {
        method: "GET",
        headers: { Authorization: `Bearer ${config.apiKey}` },
        redirect: "manual",
        signal,
      });
    } else {
      response = await fetchImpl(THUNDER_ME_URL, {
        method: "GET",
        headers: { Authorization: `Bearer ${config.apiKey}` },
        redirect: "manual",
        signal,
      });
    }

    if (response.status >= 300 && response.status < 400) {
      return { ok: false, statusCode: response.status, errorCode: "redirect_blocked" };
    }
    if (!response.ok) {
      return { ok: false, statusCode: response.status, errorCode: `http_${response.status}` };
    }
    return { ok: true, statusCode: response.status };
  } catch (error) {
    if (isTimeoutError(error)) {
      return { ok: false, errorCode: "timeout" };
    }
    return { ok: false, errorCode: "network_error" };
  }
}
