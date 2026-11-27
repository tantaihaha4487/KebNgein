import { getEffectiveSlipApiConfig } from "@/lib/slip-verification/config";
import { assertSafeOutboundUrl } from "@/lib/slip-verification/ssrf-guard";
import { customSlipProvider } from "@/lib/slip-verification/providers/custom";
import { easyslipProvider } from "@/lib/slip-verification/providers/easyslip";
import { noneSlipProvider } from "@/lib/slip-verification/providers/none";
import { slipokProvider } from "@/lib/slip-verification/providers/slipok";
import { thunderProvider } from "@/lib/slip-verification/providers/thunder";
import type {
  ResolvedSlipApiConfig,
  SlipVerificationInput,
  SlipVerificationProvider,
  SlipVerificationProviderId,
  SlipVerificationResult,
} from "@/lib/slip-verification/types";

const PROVIDERS: Record<SlipVerificationProviderId, SlipVerificationProvider> = {
  none: noneSlipProvider,
  slipok: slipokProvider,
  easyslip: easyslipProvider,
  thunder: thunderProvider,
  custom: customSlipProvider,
};

export function getSlipVerificationProvider(id: SlipVerificationProviderId): SlipVerificationProvider {
  return PROVIDERS[id] ?? noneSlipProvider;
}

export async function verifySlipWithConfiguredProvider(
  input: SlipVerificationInput,
  configOverride?: ResolvedSlipApiConfig
): Promise<{ result: SlipVerificationResult; config: ResolvedSlipApiConfig }> {
  const config = configOverride ?? (await getEffectiveSlipApiConfig());
  if (!config.enabled || config.provider === "none") {
    const result = await noneSlipProvider.verify(input, config);
    return { result, config };
  }
  const provider = getSlipVerificationProvider(config.provider);
  const result = await provider.verify(input, config);
  return { result, config };
}

/**
 * Validates configuration completeness and tests endpoint reachability without
 * charging a paid slip lookup (or runs a harmless probe where supported).
 */
export async function testSlipApiConfiguration(
  configOverride?: ResolvedSlipApiConfig
): Promise<{ ok: boolean; message: string }> {
  const config = configOverride ?? (await getEffectiveSlipApiConfig());
  if (!config.enabled || config.provider === "none") {
    return {
      ok: true,
      message: "โหมด BOT Mini-QR ภายในพร้อมใช้งาน (ยังไม่ได้เปิดใช้ API ภายนอก)",
    };
  }

  if (config.provider === "slipok") {
    if (!config.branchId || !config.apiKey) {
      return { ok: false, message: "กรุณาระบุ SlipOK Branch ID และ API Key ให้ครบถ้วน" };
    }
    try {
      const response = await fetch(
        `https://api.slipok.com/api/line/apikey/${encodeURIComponent(config.branchId)}/quota`,
        {
          method: "GET",
          headers: { "x-authorization": config.apiKey },
          signal: AbortSignal.timeout(config.timeoutMs),
        }
      );
      if (response.status === 401 || response.status === 403) {
        return { ok: false, message: "API Key หรือ Branch ID ของ SlipOK ไม่ถูกต้อง" };
      }
      if (!response.ok) {
        return { ok: false, message: `เชื่อมต่อ SlipOK ไม่สำเร็จ (HTTP ${response.status})` };
      }
      return { ok: true, message: "เชื่อมต่อ SlipOK และตรวจสอบสิทธิ์สำเร็จ" };
    } catch (err) {
      return {
        ok: false,
        message: `ไม่สามารถติดต่อ SlipOK ได้: ${err instanceof Error ? err.message : "unknown error"}`,
      };
    }
  }

  if (config.provider === "easyslip") {
    if (!config.apiKey) {
      return { ok: false, message: "กรุณาระบุ EasySlip Access Token" };
    }
    try {
      const response = await fetch("https://developer.easyslip.com/api/v1/me", {
        method: "GET",
        headers: { Authorization: `Bearer ${config.apiKey}` },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        return { ok: false, message: "Access Token ของ EasySlip ไม่ถูกต้อง" };
      }
      if (!response.ok) {
        return { ok: false, message: `เชื่อมต่อ EasySlip ไม่สำเร็จ (HTTP ${response.status})` };
      }
      return { ok: true, message: "เชื่อมต่อ EasySlip และตรวจสอบสิทธิ์สำเร็จ" };
    } catch (err) {
      return {
        ok: false,
        message: `ไม่สามารถติดต่อ EasySlip ได้: ${err instanceof Error ? err.message : "unknown error"}`,
      };
    }
  }

  if (config.provider === "thunder") {
    if (!config.apiKey) {
      return { ok: false, message: "กรุณาระบุ Thunder API Key" };
    }
    try {
      const response = await fetch("https://api.thunder.in.th/v1/me", {
        method: "GET",
        headers: { Authorization: `Bearer ${config.apiKey}` },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        return { ok: false, message: "API Key ของ Thunder ไม่ถูกต้อง" };
      }
      if (!response.ok) {
        return { ok: false, message: `เชื่อมต่อ Thunder ไม่สำเร็จ (HTTP ${response.status})` };
      }
      return { ok: true, message: "เชื่อมต่อ Thunder และตรวจสอบสิทธิ์สำเร็จ" };
    } catch (err) {
      return {
        ok: false,
        message: `ไม่สามารถติดต่อ Thunder ได้: ${err instanceof Error ? err.message : "unknown error"}`,
      };
    }
  }

  if (config.provider === "custom") {
    try {
      const safeUrl = await assertSafeOutboundUrl(config.customUrl);
      const headers: Record<string, string> = {};
      if (config.apiKey) {
        const headerName = config.customAuthHeader.trim() || "Authorization";
        headers[headerName] =
          headerName.toLowerCase() === "authorization" && !config.apiKey.includes(" ")
            ? `Bearer ${config.apiKey}`
            : config.apiKey;
      }
      const response = await fetch(safeUrl, {
        method: "OPTIONS",
        headers,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (response.status === 401 || response.status === 403) {
        return { ok: false, message: "Custom API ปฏิเสธสิทธิ์การเข้าถึง (401/403)" };
      }
      return {
        ok: true,
        message: `Custom API ปลอดภัยและตอบสนองได้ (HTTP ${response.status})`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "ตรวจสอบ Custom API ไม่สำเร็จ",
      };
    }
  }

  return { ok: false, message: "ไม่รู้จักผู้ให้บริการที่เลือก" };
}
