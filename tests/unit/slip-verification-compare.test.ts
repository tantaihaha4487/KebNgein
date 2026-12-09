import assert from "node:assert/strict";
import test from "node:test";
import {
  compareVerifiedAmount,
  compareVerifiedReceiver,
  deriveVerificationStatus,
} from "@/lib/slip-verification/compare";

test("compareVerifiedAmount matches exact satang and reports mismatches/unavailable", () => {
  assert.equal(compareVerifiedAmount(25_000, 25_000), "match");
  assert.equal(compareVerifiedAmount(24_900, 25_000), "mismatch");
  assert.equal(compareVerifiedAmount(null, 25_000), "unavailable");
  assert.equal(compareVerifiedAmount(undefined, 25_000), "unavailable");
});

test("compareVerifiedReceiver matches masked PromptPay/bank accounts and normalized Thai/EN names", () => {
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-xxx-5678", receiverName: "นาย สมชาย ใจดี" },
      { promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" },
    ),
    "match",
  );

  // KBank-style mask keeping middle-end digits with trailing x (equal length)
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-x-x6789-x", receiverName: "น.ส. วรรณา ศ." },
      { bankAccountNumber: "1234567890", bankAccountName: "วรรณา ศรีสุข" },
    ),
    "match",
  );

  // Unequal-length KBank mask (suffix-aligned positional match and mismatch)
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-x-x6789-x", receiverName: "น.ส. วรรณา ศ." },
      { bankAccountNumber: "001234567890", bankAccountName: "วรรณา ศรีสุข" },
    ),
    "match",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xx-x6789-x", receiverName: "น.ส. วรรณา ศ." },
      { bankAccountNumber: "1234567890", bankAccountName: "วรรณา ศรีสุข" },
    ),
    "match",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-x-x6789-x", receiverName: "น.ส. วรรณา ศ." },
      { bankAccountNumber: "001234567800", bankAccountName: "วรรณา ศรีสุข" },
    ),
    "mismatch",
  );

  // GSB MyMo / PromptPay-style mask with middle x's (e.g. 09xxxx1330)
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "09xxxx1330", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0912341330", promptPayRecipientName: "นาย ชานนท์ สายแจ้" },
    ),
    "match",
  );

  // Wrong prefix on a middle-masked PromptPay number must still mismatch
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "08xxxx1330", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0912341330", promptPayRecipientName: "นาย ชานนท์ สายแจ้" },
    ),
    "mismatch",
  );

  // Krungsri uppercase X mask and 66-prefixed PromptPay phone
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "XXXXX4035X", receiverName: "นาย ชานนท์ ส" },
      { bankAccountNumber: "1234540359", bankAccountName: "ชานนท์ สายแจ้" },
    ),
    "match",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+669xxxx1330", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0912341330", promptPayRecipientName: "ชานนท์ สายแจ้" },
    ),
    "match",
  );

  // Country-code 66 rewrite must NOT apply to bank accounts, national IDs, or non-full-length patterns
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+669xxxx1330", receiverName: "นาย ชานนท์ ส" },
      { bankAccountNumber: "0912341330", bankAccountName: "ชานนท์ สายแจ้" },
    ),
    "mismatch",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+669xxxx1330", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0120912341330", promptPayRecipientName: "ชานนท์ สายแจ้" },
    ),
    "mismatch",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+66xxx1330", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0801231330", promptPayRecipientName: "ชานนท์ สายแจ้" },
    ),
    "mismatch",
  );

  // Insufficient visible receiver digits after country code (must not count 66 or inserted 0)
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+669xxxxxx30" },
      { promptPayId: "0912341330" },
    ),
    "unavailable",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+66xxxxxxx30" },
      { promptPayId: "0912341330", bankAccountNumber: "1234567890" },
    ),
    "unavailable",
  );
  assert.equal(
    deriveVerificationStatus(
      compareVerifiedAmount(7_000, 7_000),
      compareVerifiedReceiver(
        { receiverAccount: "+669xxxxxx30" },
        { promptPayId: "0912341330" },
      ),
    ),
    "verified_inconclusive",
  );
  // When visible digits agree but are < 4, existing name fallback still yields verified_match
  assert.equal(
    deriveVerificationStatus(
      compareVerifiedAmount(7_000, 7_000),
      compareVerifiedReceiver(
        { receiverAccount: "+669xxxxxx30", receiverName: "นาย ชานนท์ ส" },
        { promptPayId: "0912341330", promptPayRecipientName: "ชานนท์ สายแจ้" },
      ),
    ),
    "verified_match",
  );
  // Conflicting visible digits with < 4 subscriber digits must still mismatch even when name matches
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "+668xxxxxx30", receiverName: "นาย ชานนท์ ส" },
      { promptPayId: "0912341330", promptPayRecipientName: "ชานนท์ สายแจ้" },
    ),
    "mismatch",
  );
  assert.equal(
    deriveVerificationStatus(
      compareVerifiedAmount(7_000, 7_000),
      compareVerifiedReceiver(
        { receiverAccount: "+669xxxxxx99", receiverName: "นาย ชานนท์ ส" },
        { promptPayId: "0912341330", promptPayRecipientName: "ชานนท์ สายแจ้" },
      ),
    ),
    "verified_mismatch",
  );

  // Wrong trailing account digits
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-xxx-9999", receiverName: "สมชาย ใจดี" },
      { promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" },
    ),
    "mismatch",
  );

  // Different recipient first name sharing surname
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-xxx-5678", receiverName: "สมหญิง ใจดี" },
      { promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" },
    ),
    "mismatch",
  );

  // Cross-script (Thai configured vs Latin slip name) does not false-mismatch
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-xxx-5678", receiverName: "MR. SOMCHAI J" },
      { promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" },
    ),
    "match",
  );

  // Unavailable when neither account nor name can be compared
  assert.equal(compareVerifiedReceiver({}, {}), "unavailable");
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: null, receiverName: null },
      { promptPayId: "0812345678", promptPayRecipientName: "สมชาย ใจดี" },
    ),
    "unavailable",
  );
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-xxx-5678", receiverName: "นาย สมชาย ใจดี" },
      { promptPayId: "", promptPayRecipientName: "" },
    ),
    "unavailable",
  );
});

test("deriveVerificationStatus requires evidence on both checks for verified_match, preserves mismatches, and yields verified_inconclusive when missing evidence", () => {
  assert.equal(deriveVerificationStatus("match", "match"), "verified_match");

  assert.equal(deriveVerificationStatus("match", "unavailable"), "verified_inconclusive");
  assert.equal(deriveVerificationStatus("unavailable", "match"), "verified_inconclusive");
  assert.equal(deriveVerificationStatus("unavailable", "unavailable"), "verified_inconclusive");

  assert.equal(deriveVerificationStatus("mismatch", "match"), "verified_mismatch");
  assert.equal(deriveVerificationStatus("match", "mismatch"), "verified_mismatch");
  assert.equal(deriveVerificationStatus("mismatch", "unavailable"), "verified_mismatch");
  assert.equal(deriveVerificationStatus("unavailable", "mismatch"), "verified_mismatch");
  assert.equal(deriveVerificationStatus("mismatch", "mismatch"), "verified_mismatch");
});
