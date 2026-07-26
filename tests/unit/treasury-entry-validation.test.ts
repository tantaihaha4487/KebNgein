import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateTreasuryEntryInput } from "@/lib/validation/treasury-entry";

/** A calendar date offset from today in Asia/Bangkok, formatted YYYY-MM-DD. */
function bangkokDate(dayOffset = 0): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + dayOffset);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    entryType: "expense",
    title: "ค่าน้ำดื่มงานกีฬาสี",
    amountBaht: 250.5,
    occurredOn: bangkokDate(0),
    ...overrides,
  };
}

describe("validateTreasuryEntryInput", () => {
  test("accepts a well-formed expense and converts baht to integer satang", () => {
    const result = validateTreasuryEntryInput(validInput());
    assert.equal(result.valid, true);
    assert.ok(result.valid);
    // Money is integer satang everywhere below the display boundary — 250.50 baht is 25050 satang,
    // never a float. A float here would compound into the central balance on every read.
    assert.equal(result.value.amountSatang, 25050);
    assert.equal(Number.isInteger(result.value.amountSatang), true);
    assert.equal(result.value.entryType, "expense");
    assert.equal(result.value.title, "ค่าน้ำดื่มงานกีฬาสี");
  });

  test("accepts income as well as expense", () => {
    const result = validateTreasuryEntryInput(validInput({ entryType: "income" }));
    assert.ok(result.valid);
    assert.equal(result.value.entryType, "income");
  });

  test("rejects an unknown entry type", () => {
    for (const entryType of ["transfer", "", null, undefined, 1]) {
      const result = validateTreasuryEntryInput(validInput({ entryType }));
      assert.equal(result.valid, false, `entryType ${String(entryType)} must be rejected`);
    }
  });

  test("trims the title and rejects one that is empty or whitespace-only", () => {
    const trimmed = validateTreasuryEntryInput(validInput({ title: "  ค่าขนม  " }));
    assert.ok(trimmed.valid);
    assert.equal(trimmed.value.title, "ค่าขนม");

    for (const title of ["", "   ", null, 42]) {
      const result = validateTreasuryEntryInput(validInput({ title }));
      assert.equal(result.valid, false, `title ${JSON.stringify(title)} must be rejected`);
    }
  });

  test("rejects a title longer than 200 characters", () => {
    assert.ok(validateTreasuryEntryInput(validInput({ title: "ก".repeat(200) })).valid);
    assert.equal(validateTreasuryEntryInput(validInput({ title: "ก".repeat(201) })).valid, false);
  });

  test("rejects zero, negative, and more-than-two-decimal amounts", () => {
    for (const amountBaht of [0, -1, -0.01, 10.005, Number.NaN, Infinity, "abc"]) {
      const result = validateTreasuryEntryInput(validInput({ amountBaht }));
      assert.equal(result.valid, false, `amount ${String(amountBaht)} must be rejected`);
    }
  });

  test("accepts amounts whose satang conversion is exact despite IEEE-754 drift", () => {
    // 10.10 * 100 is 1009.9999999999999 in binary floating point. A naive
    // Number.isInteger(value * 100) check would reject a perfectly ordinary price.
    const result = validateTreasuryEntryInput(validInput({ amountBaht: 10.1 }));
    assert.ok(result.valid);
    assert.equal(result.value.amountSatang, 1010);
  });

  test("rejects a malformed or impossible date", () => {
    for (const occurredOn of ["", "not-a-date", "2026-13-01", "2026-02-30", "26-07-2026", null, 0]) {
      const result = validateTreasuryEntryInput(validInput({ occurredOn }));
      assert.equal(result.valid, false, `date ${JSON.stringify(occurredOn)} must be rejected`);
    }
  });

  test("accepts today in Asia/Bangkok but rejects tomorrow", () => {
    // The boundary is the Bangkok calendar day, not the server's. Money cannot be spent in the
    // future, and a UTC-based check would wrongly accept "tomorrow" for 7 hours every evening.
    assert.ok(validateTreasuryEntryInput(validInput({ occurredOn: bangkokDate(0) })).valid);
    assert.ok(validateTreasuryEntryInput(validInput({ occurredOn: bangkokDate(-1) })).valid);
    assert.equal(
      validateTreasuryEntryInput(validInput({ occurredOn: bangkokDate(2) })).valid,
      false,
      "a future spend date must be rejected"
    );
  });

  test("treats an omitted or blank note as null, and rejects one over 1000 characters", () => {
    const omitted = validateTreasuryEntryInput(validInput());
    assert.ok(omitted.valid);
    assert.equal(omitted.value.note, null);

    const blank = validateTreasuryEntryInput(validInput({ note: "   " }));
    assert.ok(blank.valid);
    assert.equal(blank.value.note, null);

    const kept = validateTreasuryEntryInput(validInput({ note: " ซื้อจากร้านค้าสหกรณ์ " }));
    assert.ok(kept.valid);
    assert.equal(kept.value.note, "ซื้อจากร้านค้าสหกรณ์");

    assert.ok(validateTreasuryEntryInput(validInput({ note: "n".repeat(1000) })).valid);
    assert.equal(validateTreasuryEntryInput(validInput({ note: "n".repeat(1001) })).valid, false);
  });

  test("every rejection carries a Thai message the member-facing UI can show as-is", () => {
    const result = validateTreasuryEntryInput(validInput({ title: "" }));
    assert.equal(result.valid, false);
    assert.ok(!result.valid);
    assert.match(result.error, /[฀-๿]/, "error message must be Thai");
  });
});
