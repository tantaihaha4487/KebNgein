import { validationCsvImportMessages as messages } from "@/i18n/messages/th/errors/validation";
import { formatMessage } from "@/i18n/format-message";

import { isValidStudentId, normalizeStudentId } from "@/lib/validation/student-id";
import { deriveCohortCode } from "@/lib/cohorts";

export const CSV_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_IMPORT_MAX_ROWS = 10_000;

const REQUIRED_COLUMNS = ["studentId", "fullName"] as const;
const KNOWN_COLUMNS = new Set(["studentId", "fullName", "nickname", "email"]);

export type StudentImportRow = {
  studentId: string;
  fullName: string;
  nickname: string | null;
  rosterEmail: string | null;
};

export type CsvImportRowError = { row: number; message: string };

export type CsvImportResult =
  | { ok: true; rows: StudentImportRow[] }
  | { ok: false; errors: CsvImportRowError[] };

/** Splits a single CSV line into fields, supporting RFC4180-style `"quoted,fields"` with `""` escapes. */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields.map((f) => f.trim());
}

/**
 * Parses and validates a CSV of Student Records per requirement §11.3: every
 * row must be valid before anything is returned (all-or-nothing), duplicate
 * studentIds within the file are rejected, and row-level errors are
 * reported together rather than stopping at the first bad row. This does
 * NOT check the database for already-existing studentIds — that requires a
 * DB round trip and belongs in the API route calling this function.
 */
export function validateCsvImport(csvText: string): CsvImportResult {
  if (csvText.length > CSV_IMPORT_MAX_BYTES || new TextEncoder().encode(csvText).byteLength > CSV_IMPORT_MAX_BYTES) {
    return { ok: false, errors: [{ row: 0, message: messages.message }] };
  }
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i <= csvText.length; i++) {
    if (i !== csvText.length && csvText[i] !== "\r" && csvText[i] !== "\n") continue;
    const line = csvText.slice(start, i);
    if (csvText[i] === "\r" && csvText[i + 1] === "\n") i++;
    start = i + 1;
    if (line.trim() !== "") lines.push(line);
    if (lines.length > CSV_IMPORT_MAX_ROWS + 1) {
      return { ok: false, errors: [{ row: 0, message: messages.importMessage }] };
    }
  }

  if (lines.length === 0) {
    return { ok: false, errors: [{ row: 0, message: messages.message2 }] };
  }

  const header = parseCsvLine(lines[0]).map((h) => h.trim());
  const missingColumns = REQUIRED_COLUMNS.filter((col) => !header.includes(col));
  if (missingColumns.length > 0) {
    return {
      ok: false,
      errors: [{ row: 0, message: formatMessage(messages.notFoundMessage, { missingColumns: `${missingColumns.join(", ")}` }) }],
    };
  }

  const unknownColumns = header.filter((col) => !KNOWN_COLUMNS.has(col));
  if (unknownColumns.length > 0) {
    return {
      ok: false,
      errors: [{ row: 0, message: formatMessage(messages.message3, { unknownColumns: `${unknownColumns.join(", ")}` }) }],
    };
  }

  const dataLines = lines.slice(1);
  const errors: CsvImportRowError[] = [];
  const rows: StudentImportRow[] = [];
  const seenStudentIds = new Map<string, number>();

  dataLines.forEach((line, index) => {
    const rowNumber = index + 2; // +1 for header row, +1 for 1-indexing
    const fields = parseCsvLine(line);
    if (fields.length !== header.length) {
      errors.push({ row: rowNumber, message: formatMessage(messages.message4, { length: `${fields.length}` }) });
      return;
    }

    const record: Record<string, string> = {};
    header.forEach((col, i) => {
      record[col] = fields[i];
    });

    const studentId = normalizeStudentId(record.studentId ?? "");
    const fullName = (record.fullName ?? "").trim();
    const nickname = (record.nickname ?? "").trim();
    const email = (record.email ?? "").trim();

    if (!isValidStudentId(studentId)) {
      errors.push({ row: rowNumber, message: formatMessage(messages.message5, { value: `${record.studentId ?? ""}` }) });
      return;
    }
    if (!fullName) {
      errors.push({ row: rowNumber, message: messages.requiredMessage });
      return;
    }

    const firstSeenRow = seenStudentIds.get(studentId);
    if (firstSeenRow !== undefined) {
      errors.push({ row: rowNumber, message: formatMessage(messages.message6, { firstSeenRow: `${firstSeenRow}`, studentId: `${studentId}` }) });
      return;
    }
    seenStudentIds.set(studentId, rowNumber);

    rows.push({
      studentId,
      fullName,
      nickname: nickname || null,
      rosterEmail: email || null,
    });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, rows };
}

/** Rejects unknown cohort prefixes before any imported record is written. */
export function validateCsvCohortAssignments(
  rows: StudentImportRow[],
  existingCohortCodes: ReadonlySet<string>
): CsvImportRowError[] {
  return rows.flatMap((row, index) => {
    const cohortCode = deriveCohortCode(row.studentId);
    return existingCohortCodes.has(cohortCode)
      ? []
      : [{ row: index + 2, message: formatMessage(messages.notFoundMessage2, { cohortCode: `${cohortCode}`, studentId: `${row.studentId}` }) }];
  });
}
