import assert from "node:assert/strict";
import test from "node:test";
import { AuthorizationError } from "@/lib/auth/session";
import { parseBatchInput } from "@/app/api/admin/system/batches/batch-input";
import { createBatchPreviewPostHandler } from "@/app/api/admin/system/batches/preview/handler";
import { createBatchPostHandler } from "@/app/api/admin/system/batches/post-handler";

const validInput = {
  title: "กิจกรรมคณะ",
  reason: "ค่าใช้จ่ายกิจกรรม",
  amountBaht: "12.34",
  dueDate: "2026-10-20",
  groupIds: ["000000000000000000000065"],
};

test("batch amount input converts positive baht to integer satang", () => {
  const parsed = parseBatchInput(validInput);
  assert.equal(parsed.valid, true);
  if (!parsed.valid) return;
  assert.equal(parsed.value.amountPerMemberSatang, 1234);
  assert.equal(parsed.value.dueDate.toISOString(), "2026-10-20T00:00:00.000Z");
});

test("batch amount input rejects zero, negative, and sub-satang amounts", () => {
  for (const amountBaht of ["0", "-1", "12.345"]) {
    const parsed = parseBatchInput({ ...validInput, amountBaht });
    assert.equal(parsed.valid, false, `expected ${amountBaht} baht to be rejected`);
  }
});

test("batch preview API returns the super-admin guard error for a non-super admin", async () => {
  const post = createBatchPreviewPostHandler({
    authorize: async () => {
      throw new AuthorizationError("ต้องเป็น Super admin เท่านั้น", 403);
    },
  });
  const response = await post(new Request("http://localhost/api/admin/system/batches/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validInput),
  }));

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Super admin/);
});

test("batch create API rejects a non-super admin before invoking the create service", async () => {
  const post = createBatchPostHandler({
    authorize: async () => {
      throw new AuthorizationError("ต้องเป็น Super admin เท่านั้น", 403);
    },
    create: async () => {
      throw new Error("create must not run for a non-super admin");
    },
  });
  const response = await post(new Request("http://localhost/api/admin/system/batches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validInput),
  }));

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Super admin/);
});
