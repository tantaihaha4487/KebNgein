import { validationRegRosterMessages as messages } from "@/i18n/messages/th/errors/validation";
import { formatMessage } from "@/i18n/format-message";

import { isValidStudentId, normalizeStudentId } from "@/lib/validation/student-id";

/**
 * Parses the roster export from UBU REG's "รายชื่อนักศึกษา" page
 * (reg3.ubu.ac.th/registrar/studentByProgram.asp, Word icon). Despite the
 * `.doc` name the download is RTF with Thai text as raw code page 874 bytes:
 * one table whose header row is ลำดับ | รหัสประจำตัว | ชื่อ | สถานภาพ, plus a
 * legend table mapping status codes to labels. Pure; no database access.
 */

export const REG_ROSTER_MAX_BYTES = 5 * 1024 * 1024;
export const REG_ROSTER_MAX_ROWS = 10_000;

/** REG status codes for students still enrolled: กำลังศึกษา, รักษาสภาพ, ลาพัก, ผ่อนผันค่าธรรมเนียม. */
export const REG_ENROLLED_STATUS_CODES: ReadonlySet<string> = new Set(["10", "11", "12", "13"]);

export type RegRosterRow = {
  /** 1-based position among the file's data rows, for error messages. */
  row: number;
  studentId: string;
  fullName: string;
  statusCode: string;
  statusLabel: string | null;
  enrolled: boolean;
};

export type RegRosterError = { row: number; message: string };

export type RegRosterResult =
  | { ok: true; program: string | null; entryYear: string | null; rows: RegRosterRow[] }
  | { ok: false; errors: RegRosterError[] };

type RtfTable = { rows: string[][]; lines: string[] };

/**
 * Destinations whose text is never document content. Page headers stay: REG puts
 * the program, entry year and the roster's column header row there.
 */
const SKIPPED_DESTINATIONS = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "shp", "shpinst", "shppict", "nonshppict",
  "object", "objdata", "listtable", "listoverridetable", "rsidtbl", "xmlnstbl", "generator", "latentstyles",
  "datastore", "themedata", "colorschememapping", "fldinst", "filetbl", "revtbl", "pgdsctbl",
]);

function decoderFor(codePage: string | null): TextDecoder {
  try {
    return new TextDecoder(codePage ? `windows-${codePage}` : "windows-874");
  } catch {
    return new TextDecoder("windows-874");
  }
}

function isRtf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 16)).trimStart();
  return head.startsWith("{\\rtf");
}

/** Extracts table rows (split on \cell / \row) and free paragraphs from RTF bytes. */
function readRtf(bytes: Uint8Array): RtfTable {
  const latin = new TextDecoder("latin1").decode(bytes.subarray(0, 512));
  const decoder = decoderFor(/\\ansicpg(\d+)/.exec(latin)?.[1] ?? null);

  const rows: string[][] = [];
  const lines: string[] = [];
  let cells: string[] = [];
  let text = "";
  let pending: number[] = [];

  type Frame = { skip: boolean; uc: number };
  const stack: Frame[] = [];
  let frame: Frame = { skip: false, uc: 1 };
  let skipChars = 0;
  let groupStart = false;

  const flushBytes = () => {
    if (pending.length === 0) return;
    if (!frame.skip) text += decoder.decode(Uint8Array.from(pending));
    pending = [];
  };
  const emit = (value: string) => {
    flushBytes();
    if (!frame.skip) text += value;
  };

  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    if (byte === 0x7b /* { */) {
      flushBytes();
      stack.push(frame);
      frame = { ...frame };
      groupStart = true;
      i++;
      continue;
    }
    if (byte === 0x7d /* } */) {
      flushBytes();
      frame = stack.pop() ?? { skip: false, uc: 1 };
      groupStart = false;
      i++;
      continue;
    }
    if (byte === 0x5c /* \ */) {
      const next = bytes[i + 1];
      if (next === undefined) break;
      const nextChar = String.fromCharCode(next);
      if (/[a-zA-Z]/.test(nextChar)) {
        let j = i + 1;
        while (j < bytes.length && /[a-zA-Z]/.test(String.fromCharCode(bytes[j]))) j++;
        const word = new TextDecoder("latin1").decode(bytes.subarray(i + 1, j));
        let k = j;
        if (bytes[k] === 0x2d /* - */) k++;
        while (k < bytes.length && bytes[k] >= 0x30 && bytes[k] <= 0x39) k++;
        const param = k > j ? Number(new TextDecoder("latin1").decode(bytes.subarray(j, k))) : null;
        if (bytes[k] === 0x20) k++;
        i = k;

        const firstInGroup = groupStart;
        groupStart = false;
        if (firstInGroup && SKIPPED_DESTINATIONS.has(word)) {
          flushBytes();
          frame.skip = true;
          continue;
        }
        if (skipChars > 0 && word !== "u") skipChars = 0;
        switch (word) {
          case "par":
          case "line":
            flushBytes();
            if (!frame.skip) {
              if (cells.length === 0 && text.trim() !== "") {
                lines.push(text);
                text = "";
              } else {
                text += "\n";
              }
            }
            break;
          case "tab":
            emit("\t");
            break;
          case "cell":
          case "nestcell":
            flushBytes();
            if (!frame.skip) {
              cells.push(text);
              text = "";
            }
            break;
          case "row":
          case "nestrow":
            flushBytes();
            if (!frame.skip) {
              if (cells.length > 0) rows.push(cells);
              cells = [];
              text = "";
            }
            break;
          case "uc":
            frame.uc = param ?? 1;
            break;
          case "u":
            if (param !== null) {
              emit(String.fromCharCode(param < 0 ? param + 65536 : param));
              skipChars = frame.uc;
            }
            break;
          default:
            break;
        }
        continue;
      }
      groupStart = false;
      if (nextChar === "*") {
        flushBytes();
        frame.skip = true;
        i += 2;
        continue;
      }
      if (nextChar === "'") {
        const hex = new TextDecoder("latin1").decode(bytes.subarray(i + 2, i + 4));
        i += 4;
        if (skipChars > 0) {
          skipChars--;
          continue;
        }
        if (/^[0-9a-fA-F]{2}$/.test(hex)) pending.push(parseInt(hex, 16));
        continue;
      }
      if (nextChar === "~") emit(" ");
      else if (nextChar === "_") emit("-");
      else if (nextChar === "\\" || nextChar === "{" || nextChar === "}") emit(nextChar);
      else if (nextChar === "\n" || nextChar === "\r") emit("\n");
      i += 2;
      continue;
    }
    groupStart = false;
    if (byte === 0x0d || byte === 0x0a) {
      i++;
      continue;
    }
    if (skipChars > 0) {
      skipChars--;
      i++;
      continue;
    }
    if (!frame.skip) pending.push(byte);
    i++;
  }
  flushBytes();
  if (text.trim() !== "") lines.push(text);
  return { rows, lines };
}

const clean = (value: string) => value.replace(/[\s ]+/g, " ").trim();

function findColumn(header: string[], label: string): number {
  return header.findIndex((cell) => cell === label);
}

/** "10 : กำลังศึกษา, 11 : รักษาสภาพนักศึกษา, …" → Map(code → label). */
function readStatusLegend(texts: string[]): Map<string, string> {
  const legend = new Map<string, string>();
  for (const value of texts) {
    for (const match of value.matchAll(/(\d{2})\s*:\s*([^,]+?)(?=\s*,\s*\d{2}\s*:|\s*$)/g)) {
      if (!legend.has(match[1])) legend.set(match[1], clean(match[2]));
    }
  }
  return legend;
}

function readField(texts: string[], label: string): string | null {
  for (const value of texts) {
    const index = value.indexOf(label);
    if (index === -1) continue;
    const rest = clean(value.slice(index + label.length));
    if (rest) return rest;
  }
  return null;
}

export function parseRegRoster(bytes: Uint8Array): RegRosterResult {
  if (bytes.byteLength > REG_ROSTER_MAX_BYTES) {
    return { ok: false, errors: [{ row: 0, message: messages.message }] };
  }
  if (!isRtf(bytes)) {
    return {
      ok: false,
      errors: [{ row: 0, message: messages.message2 }],
    };
  }

  const { rows: rawRows, lines } = readRtf(bytes);
  const rows = rawRows.map((cells) => cells.map(clean));
  const headerIndex = rows.findIndex(
    (cells) => cells.includes("รหัสประจำตัว") && cells.includes("ชื่อ") && cells.includes("สถานภาพ")
  );
  if (headerIndex === -1) {
    return { ok: false, errors: [{ row: 0, message: messages.notFoundMessage }] };
  }
  const header = rows[headerIndex];
  const idColumn = findColumn(header, "รหัสประจำตัว");
  const nameColumn = findColumn(header, "ชื่อ");
  const statusColumn = findColumn(header, "สถานภาพ");

  const allTexts = [...lines.map(clean), ...rows.flat()];
  const legend = readStatusLegend(rows.slice(headerIndex + 1).flat());
  // REG writes the field label and its value in one cell: "สาขาวิชา 1145168 : วิทยาการ…".
  const program = readField(allTexts, "สาขาวิชา");
  const entryYear = readField(allTexts, "ปีการศึกษาที่เข้า")?.match(/^\d{4}/)?.[0] ?? null;

  const errors: RegRosterError[] = [];
  const parsed: RegRosterRow[] = [];
  const seen = new Map<string, number>();

  // Data rows have the header's cell count; the legend table after it does not.
  const dataRows = rows
    .slice(headerIndex + 1)
    .filter((cells) => cells.length === header.length && !cells.every((cell, i) => cell === header[i]))
    .filter((cells) => cells.some((cell) => cell !== ""));
  if (dataRows.length > REG_ROSTER_MAX_ROWS) {
    return { ok: false, errors: [{ row: 0, message: messages.importMessage }] };
  }

  dataRows.forEach((cells, index) => {
    const rowNumber = index + 1;
    const studentId = normalizeStudentId(cells[idColumn] ?? "");
    const fullName = cells[nameColumn] ?? "";
    const statusCode = cells[statusColumn] ?? "";
    if (!isValidStudentId(studentId)) {
      errors.push({ row: rowNumber, message: formatMessage(messages.message3, { value: `${cells[idColumn] ?? ""}` }) });
      return;
    }
    if (!fullName) {
      errors.push({ row: rowNumber, message: formatMessage(messages.emptyMessage, { studentId: `${studentId}` }) });
      return;
    }
    const firstSeen = seen.get(studentId);
    if (firstSeen !== undefined) {
      errors.push({ row: rowNumber, message: formatMessage(messages.message4, { firstSeen: `${firstSeen}`, studentId: `${studentId}` }) });
      return;
    }
    seen.set(studentId, rowNumber);
    parsed.push({
      row: rowNumber,
      studentId,
      fullName,
      statusCode,
      statusLabel: legend.get(statusCode) ?? null,
      enrolled: REG_ENROLLED_STATUS_CODES.has(statusCode),
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  if (parsed.length === 0) {
    return { ok: false, errors: [{ row: 0, message: messages.notFoundMessage2 }] };
  }
  return { ok: true, program, entryYear, rows: parsed };
}
