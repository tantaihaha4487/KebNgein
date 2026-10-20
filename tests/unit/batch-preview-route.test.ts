import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import type { Session } from "next-auth";
import { createBatchPreviewPostHandler } from "@/app/api/admin/system/batches/preview/handler";
import { CohortGroupModel } from "@/lib/db/models";
import { connectTestDb, disconnectTestDb } from "../setup/test-db";

const ARCHIVED_COHORT_CODE = "98";

before(connectTestDb);
after(async () => {
  await CohortGroupModel.deleteMany({ cohortCode: ARCHIVED_COHORT_CODE });
  await disconnectTestDb();
});

test("batch preview API rejects an archived cohort", async () => {
  await CohortGroupModel.deleteMany({ cohortCode: ARCHIVED_COHORT_CODE });
  const archived = await CohortGroupModel.create({ cohortCode: ARCHIVED_COHORT_CODE, status: "archived" });
  const post = createBatchPreviewPostHandler({ authorize: async () => ({ isSuperAdmin: true } as Session["user"]) });
  const response = await post(new Request("http://localhost/api/admin/system/batches/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "กิจกรรมคณะ",
      reason: "ค่าใช้จ่ายกิจกรรม",
      amountBaht: "12.34",
      dueDate: "2026-10-20",
      groupIds: [String(archived._id)],
    }),
  }));

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /ปิดการใช้งาน/);
});
