import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseSlipOcrText } from "@/lib/ocr/parse-slip-text";

describe("parseSlipOcrText", () => {
  test("extracts amount labeled with จำนวนเงิน", () => {
    const result = parseSlipOcrText("โอนเงินสำเร็จ\nจำนวนเงิน 1,234.56 บาท\nวันที่ 12/01/68 14:30");
    assert.equal(result.amountSatang, 123456);
  });

  test("extracts amount suffixed with บาท when unlabeled", () => {
    const result = parseSlipOcrText("รายการโอนเงิน\n500.00 บาท");
    assert.equal(result.amountSatang, 50000);
  });

  test("returns null amount when nothing matches", () => {
    const result = parseSlipOcrText("ไม่มีข้อมูลยอดเงิน");
    assert.equal(result.amountSatang, null);
  });

  test("extracts numeric dd/mm/yy Buddhist-era date with time as Bangkok time", () => {
    const result = parseSlipOcrText("วันที่ 12/01/68 14:30:00");
    assert.ok(result.dateTime);
    // 12 Jan 2025 14:30 Bangkok (UTC+7) => 07:30 UTC
    assert.equal(result.dateTime?.toISOString(), "2025-01-12T07:30:00.000Z");
  });

  test("extracts Thai month-name date", () => {
    const result = parseSlipOcrText("12 ม.ค. 68 09:00");
    assert.ok(result.dateTime);
    assert.equal(result.dateTime?.toISOString(), "2025-01-12T02:00:00.000Z");
  });

  test("extracts reference id", () => {
    const result = parseSlipOcrText("เลขที่รายการ: ABC123456789");
    assert.equal(result.referenceId, "ABC123456789");
  });

  test("extracts English Ref label", () => {
    const result = parseSlipOcrText("Ref: XYZ987654");
    assert.equal(result.referenceId, "XYZ987654");
  });

  test("extracts receiver text", () => {
    const result = parseSlipOcrText("ไปยัง: นายเอ บีซี\nจำนวนเงิน 100.00 บาท");
    assert.equal(result.receiverText, "นายเอ บีซี");
  });

  test("returns all nulls for empty text", () => {
    const result = parseSlipOcrText("");
    assert.deepEqual(result, {
      amountSatang: null,
      dateTime: null,
      referenceId: null,
      receiverText: null,
    });
  });
});
