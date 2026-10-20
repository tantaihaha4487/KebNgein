import type { BatchInput } from "@/lib/batches/create-batch";
import { validateUrgentCollectionInput } from "@/lib/billing/validate-urgent-collection-input";

export type ParsedBatchInput = BatchInput;
export type BatchInputResult =
  | { valid: true; value: ParsedBatchInput }
  | { valid: false; error: string };

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Keeps batch collection fields on the same validation and satang path as urgent collections. */
export function parseBatchInput(raw: Record<string, unknown>): BatchInputResult {
  if (typeof raw.title !== "string" || typeof raw.reason !== "string") {
    return { valid: false, error: "กรุณาระบุหัวข้อรายการและเหตุผล" };
  }
  if (typeof raw.amountBaht !== "string" && typeof raw.amountBaht !== "number") {
    return { valid: false, error: "จำนวนเงินไม่ถูกต้อง" };
  }
  if (!isCalendarDate(raw.dueDate)) {
    return { valid: false, error: "วันครบกำหนดไม่ถูกต้อง" };
  }

  let groupIds: string[] | undefined;
  if (raw.groupIds !== undefined) {
    if (!Array.isArray(raw.groupIds) || !raw.groupIds.every((id) => typeof id === "string")) {
      return { valid: false, error: "รายชื่อรุ่นไม่ถูกต้อง" };
    }
    groupIds = raw.groupIds as string[];
  }

  let batchId: string | undefined;
  if (raw.batchId !== undefined) {
    if (typeof raw.batchId !== "string") return { valid: false, error: "รหัสรายการชุดไม่ถูกต้อง" };
    batchId = raw.batchId;
  }

  const urgent = validateUrgentCollectionInput({
    title: raw.title,
    reason: raw.reason,
    amountBaht: raw.amountBaht,
    dueDate: raw.dueDate,
  });
  if (!urgent.valid) return urgent;

  return {
    valid: true,
    value: {
      title: urgent.value.title,
      reason: urgent.value.reason,
      amountPerMemberSatang: urgent.value.amountSatang,
      dueDate: urgent.value.dueDate,
      groupIds,
      batchId,
    },
  };
}
