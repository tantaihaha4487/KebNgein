import assert from "node:assert/strict";
import test from "node:test";
import { memberReplyInput } from "@/lib/problem-reports/input";

test("member replies accept only nonempty bounded plain text", () => {
  assert.deepEqual(memberReplyInput.parse({ reply: "  extra information  " }), { reply: "extra information" });
  assert.equal(memberReplyInput.safeParse({ reply: "a".repeat(1000) }).success, true);
  for (const payload of [
    {},
    { reply: "  " },
    { reply: "a".repeat(1001) },
    { reply: 1 },
    { reply: "text", status: "new" },
    { reply: "text", authorRole: "admin" },
    { reply: "text", userId: "0123456789abcdef12345678" },
  ]) {
    assert.equal(memberReplyInput.safeParse(payload).success, false);
  }
});
