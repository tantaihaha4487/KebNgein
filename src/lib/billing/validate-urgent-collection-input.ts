import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

export type UrgentCollectionInput = {
  title: string;
  reason: string;
  amountSatang: number;
  dueDate: Date;
};

/** Requirement §14.1: title, reason, amount, and due date are all required for an urgent collection. */
export function validateUrgentCollectionInput(raw: {
  title?: unknown;
  reason?: unknown;
  amountBaht?: unknown;
  dueDate?: unknown;
}): { valid: true; value: UrgentCollectionInput } | { valid: false; error: string } {
  const title = String(raw.title ?? "").trim();
  const reason = String(raw.reason ?? "").trim();
  const amountBaht = Number(raw.amountBaht);
  const dueDate = new Date(String(raw.dueDate ?? ""));

  if (!title) return { valid: false, error: "กรุณาระบุหัวข้อรายการ" };
  if (!reason) return { valid: false, error: "กรุณาระบุเหตุผล (จำเป็นสำหรับรายการเร่งด่วน)" };
  if (!isValidPositiveAmountBaht(amountBaht)) return { valid: false, error: "จำนวนเงินไม่ถูกต้อง" };
  if (Number.isNaN(dueDate.getTime())) return { valid: false, error: "วันครบกำหนดไม่ถูกต้อง" };

  return { valid: true, value: { title, reason, amountSatang: bahtToSatang(amountBaht), dueDate } };
}
