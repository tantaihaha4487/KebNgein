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

  test("does not fabricate a date from a label word mistaken for a garbled month", () => {
    // Regression case from the reference parser: a loose "any short dotted-or-not token
    // between a day and a year" fallback previously matched "00 จำนวนเงิน 150.00" as if
    // "จำนวนเงิน" were a month name. This app doesn't port that fallback at all (it can't
    // resolve a garbled month token to a real month number), so this must stay null.
    const result = parseSlipOcrText("เวลา 15:00 จำนวนเงิน 150.00 บาท");
    assert.equal(result.dateTime, null);
  });

  test("extracts reference id via fallback when the label is OCR-mangled", () => {
    const result = parseSlipOcrText("อ้างฮิง N006773132726047937705424 เรียบร้อย");
    assert.equal(result.referenceId, "N006773132726047937705424");
  });

  test("reference id fallback does not match a masked account number", () => {
    const result = parseSlipOcrText("บัญชี XXX-X-XX539-5 โอนเงินสำเร็จ");
    assert.equal(result.referenceId, null);
  });

  test("extracts receiver from the next line when the label is alone on its own line", () => {
    const result = parseSlipOcrText("ไปยัง\nนายเอ บีซี\nจำนวนเงิน 100.00 บาท");
    assert.equal(result.receiverText, "นายเอ บีซี");
  });

  test("extracts receiver via title-prefix fallback when no keyword is present", () => {
    const result = parseSlipOcrText("โอนเงินสำเร็จ\nนายกสิกร รักไทย\nจำนวนเงิน 100.00 บาท");
    assert.equal(result.receiverText, "นายกสิกร รักไทย");
  });

  test("receiver name cleanup strips a leading icon-glyph token but keeps Thai combining marks", () => {
    const result = parseSlipOcrText("ไปยัง: 0) นางสาวณัชุพงศ์ ใจดี");
    assert.equal(result.receiverText, "นางสาวณัชุพงศ์ ใจดี");
  });

  test("receiver name cleanup preserves a Mr. title prefix", () => {
    const result = parseSlipOcrText("To: Mr. John Smith");
    assert.equal(result.receiverText, "Mr. John Smith");
  });

  /*
    Amounts written without thousands separators. `\d{1,3}(?:,\d{3})*` consumed three digits and
    never backtracked, so 1500.00 parsed as 150 — a 1,500-baht slip was read as 150 baht, on both
    the labeled pattern and the บาท-suffixed fallback. Plenty of Thai banks print ungrouped
    amounts, so this was not an edge case.
  */
  test("parses an amount with no thousands separator at full magnitude", () => {
    assert.equal(parseSlipOcrText("จำนวนเงิน 1500.00 บาท").amountSatang, 150000);
    assert.equal(parseSlipOcrText("จำนวนเงิน 10000.00 บาท").amountSatang, 1000000);
    assert.equal(parseSlipOcrText("ยอดเงิน 2000 บาท").amountSatang, 200000);
  });

  test("does not take a date or reference number as the amount when the real one is unreadable", () => {
    assert.equal(parseSlipOcrText("จำนวนเงิน\n??\n11 ธ.ค. 2569 19:24").amountSatang, null);
    assert.equal(parseSlipOcrText("จำนวนเงิน\nรหัสอ้างอิง: 634519085309I000011B9790").amountSatang, null);
  });

  test("still parses separated amounts, including multi-group ones", () => {
    assert.equal(parseSlipOcrText("จำนวนเงิน 1,500.00 บาท").amountSatang, 150000);
    assert.equal(parseSlipOcrText("จำนวนเงิน 1,234,567.89 บาท").amountSatang, 123456789);
  });

  test("suffixed fallback takes the whole number when the label is mangled", () => {
    assert.equal(parseSlipOcrText("โอนเงิน 1500.00 บาท").amountSatang, 150000);
  });

  /*
    "To" was tested with includes(), so it matched inside "Total" — the amount line was accepted
    as the receiver line and the real ไปยัง line below it was never reached, yielding a
    "receiver" of "500.00 THB".
  */
  test("does not treat the word Total as the receiver keyword To", () => {
    const result = parseSlipOcrText("โอนเงินสำเร็จ\nTotal 1,500.00 THB\nไปยัง นายสมชาย ใจดี");
    assert.equal(result.receiverText, "นายสมชาย ใจดี");
  });
});
