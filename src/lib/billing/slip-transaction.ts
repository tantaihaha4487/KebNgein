export const DUPLICATE_SLIP_TRANSACTION = "เลขรายการนี้ถูกใช้ชำระแล้ว";
export const REFERENCE_USED_WITH_OTHER_BANK =
  "เลขรายการนี้เคยใช้ชำระแล้วกับรหัสธนาคารอื่น ตรวจในแอปธนาคารว่าเป็นคนละรายการก่อนอนุมัติ";
export const REFERENCE_USED_WITH_OTHER_BANK_CODE = "reference_used_with_other_bank";
export const SLIP_TRANSACTION_REFERENCE_MAX = 25;

export type SlipTransaction = {
  bankCode: string;
  referenceId: string;
};

export function isSlipBankCode(value: string): boolean {
  return /^[0-9]{3}$/.test(value) && value !== "000";
}

export function isSlipTransactionReference(value: string): boolean {
  return value.length <= SLIP_TRANSACTION_REFERENCE_MAX && /^[!-~]+$/.test(value);
}

export function slipTransactionKey(transaction: SlipTransaction): string {
  return `${transaction.bankCode}:${transaction.referenceId}`;
}

export function compareSlipOcr(transaction: SlipTransaction, ocrReferenceId?: string | null) {
  const reference = ocrReferenceId?.trim();
  if (!reference) return "unavailable";
  return transaction.referenceId === reference ? "match" : "mismatch";
}
