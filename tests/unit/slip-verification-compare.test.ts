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

  // KBank-style mask keeping middle-end digits with trailing x
  assert.equal(
    compareVerifiedReceiver(
      { receiverAccount: "xxx-x-x6789-x", receiverName: "น.ส. วรรณา ศ." },
      { bankAccountNumber: "1234567890", bankAccountName: "วรรณา ศรีสุข" },
    ),
    "match",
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
