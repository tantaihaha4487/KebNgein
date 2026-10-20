import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Session } from "next-auth";
import { assertCohortAdminAccess } from "@/lib/auth/cohort-authorization";
import { getCohortByCode } from "@/lib/cohorts";
import { createCohortStudentsGet } from "@/lib/admin/cohort-students-handler";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);

test("cohort student API returns 404 when a group admin requests another cohort", async () => {
  const [cohortA, cohortB] = await Promise.all([
    CohortGroupModel.findById(TEST_GROUP_ID).lean(),
    CohortGroupModel.findOneAndUpdate(
      { cohortCode: "66" },
      { $setOnInsert: { cohortCode: "66", status: "active" } },
      { upsert: true, returnDocument: "after" }
    ).lean(),
  ]);
  assert.ok(cohortA);
  assert.ok(cohortB);

  const user = await UserModel.create({
    googleId: `cohort-api-${Date.now()}`,
    email: `cohort-api-${Date.now()}@ubu.ac.th`,
    name: "Group admin fixture",
    groupId: cohortA._id,
    isGroupAdmin: true,
    status: "active",
  });
  const admin = {
    id: String(user._id),
    status: "active",
    isSuperAdmin: false,
    isGroupAdmin: true,
    groupId: String(cohortA._id),
  } as Session["user"];

  const guard = async (params: Promise<{ cohort: string }>) => {
    const { cohort: cohortCode } = await params;
    const cohort = await getCohortByCode(cohortCode);
    assertCohortAdminAccess(admin, cohort);
    return { groupId: String(cohort._id) };
  };
  const getStudents = createCohortStudentsGet(guard);

  const allowed = await getStudents(new Request("http://localhost/api/admin/65/students"), {
    params: Promise.resolve({ cohort: cohortA.cohortCode }),
  });
  assert.equal(allowed.status, 200);

  const denied = await getStudents(new Request(`http://localhost/api/admin/66/students?groupId=${cohortA._id}`), {
    params: Promise.resolve({ cohort: cohortB.cohortCode }),
  });
  assert.equal(denied.status, 404);
  assert.match((await denied.json()).error, /ไม่พบ/);
});
