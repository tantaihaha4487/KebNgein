/**
 * Pure EMVCo / Bank of Thailand (BOT) Mini-QR TLV parser for Thai bank transfer slips.
 * Client-safe (no Node/Mongoose/Sharp imports).
 *
 * BOT Mini-QR structure:
 *   Tag 00 (nested TLV):
 *     - Subtag 00: "000001" (BOT Mini-QR API identifier)
 *     - Subtag 01: 3-digit sending bank code (e.g. "004" KBANK, "014" SCB)
 *     - Subtag 02: bank transaction reference ID (transRef)
 *   Tag 51 (optional): "TH"
 *   Tag 63 (optional): 4-hex-char CRC-16/CCITT-FALSE over payload up to "6304"
 */

export type BotMiniQrParseResult =
  | {
      ok: true;
      sendingBank: string;
      transRef: string;
      rawPayload: string;
      countryCode: string | null;
    }
  | {
      ok: false;
      reason: "not_bot_mini_qr" | "invalid_tlv" | "invalid_crc" | "missing_fields";
    };

export type TlvEntry = {
  tag: string;
  value: string;
};

export function parseEmvTlv(raw: string): TlvEntry[] | null {
  if (typeof raw !== "string" || raw.length < 4) return null;
  const entries: TlvEntry[] = [];
  let cursor = 0;

  while (cursor < raw.length) {
    if (cursor + 4 > raw.length) return null;
    const tag = raw.slice(cursor, cursor + 2);
    const lenStr = raw.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return null;
    }
    const len = Number.parseInt(lenStr, 10);
    const valueStart = cursor + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > raw.length) return null;
    entries.push({ tag, value: raw.slice(valueStart, valueEnd) });
    cursor = valueEnd;
  }

  return entries.length > 0 ? entries : null;
}

export function computeCrc16CcittFalse(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function tlvEncode(tag: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${tag}${len}${value}`;
}

export function buildBotMiniQrPayload(
  sendingBank: string,
  transRef: string,
  countryCode = "TH"
): string {
  const normalizedBank = sendingBank.trim();
  const normalizedRef = transRef.trim();
  if (!/^\d{3}$/.test(normalizedBank)) {
    throw new Error("sendingBank must be a 3-digit code");
  }
  if (!normalizedRef || normalizedRef.length > 99) {
    throw new Error("transRef must be 1..99 characters");
  }
  const tag00Inner = [
    tlvEncode("00", "000001"),
    tlvEncode("01", normalizedBank),
    tlvEncode("02", normalizedRef),
  ].join("");
  const withoutCrc = `${tlvEncode("00", tag00Inner)}${tlvEncode("51", countryCode)}6304`;
  const crc = computeCrc16CcittFalse(withoutCrc);
  return `${withoutCrc}${crc}`;
}

export function parseBotMiniQr(rawPayload: string): BotMiniQrParseResult {
  const trimmed = rawPayload.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) {
    return { ok: false, reason: "not_bot_mini_qr" };
  }

  const rootEntries = parseEmvTlv(trimmed);
  if (!rootEntries) {
    return { ok: false, reason: "invalid_tlv" };
  }

  const crcEntry = rootEntries.find((entry) => entry.tag === "63");
  if (crcEntry) {
    if (!/^[0-9A-Fa-f]{4}$/.test(crcEntry.value)) {
      return { ok: false, reason: "invalid_crc" };
    }
    const lastTag63Index = trimmed.lastIndexOf(`6304${crcEntry.value}`);
    if (lastTag63Index === -1 || lastTag63Index + 8 !== trimmed.length) {
      return { ok: false, reason: "invalid_crc" };
    }
    const expectedCrc = computeCrc16CcittFalse(trimmed.slice(0, lastTag63Index + 4));
    if (expectedCrc !== crcEntry.value.toUpperCase()) {
      return { ok: false, reason: "invalid_crc" };
    }
  }

  const tag00 = rootEntries.find((entry) => entry.tag === "00");
  if (!tag00) {
    return { ok: false, reason: "not_bot_mini_qr" };
  }

  // Standard PromptPay receive QR has tag 00 = "01" (2 chars), not a nested TLV starting with "0006000001".
  const innerEntries = parseEmvTlv(tag00.value);
  if (!innerEntries) {
    return { ok: false, reason: "not_bot_mini_qr" };
  }

  const apiId = innerEntries.find((entry) => entry.tag === "00")?.value;
  if (apiId !== "000001") {
    return { ok: false, reason: "not_bot_mini_qr" };
  }

  const sendingBank = innerEntries.find((entry) => entry.tag === "01")?.value.trim() ?? "";
  const transRef = innerEntries.find((entry) => entry.tag === "02")?.value.trim() ?? "";
  if (!/^\d{3}$/.test(sendingBank) || transRef.length < 4 || transRef.length > 64) {
    return { ok: false, reason: "missing_fields" };
  }

  const countryCode = rootEntries.find((entry) => entry.tag === "51")?.value.trim() || null;

  return {
    ok: true,
    sendingBank,
    transRef,
    rawPayload: trimmed,
    countryCode,
  };
}
