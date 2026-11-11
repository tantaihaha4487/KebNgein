import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: cohort students API scope and ordering", () => {
  test("returns only the selected cohort roster and protects other cohorts", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const adminEmail = `e2e-qa-cohort-students-${token}@ubu.ac.th`;
    const cohortA = await createRandomTestCohort();
    const cohortB = await createRandomTestCohort();
    const studentIdA = randomTestStudentId(cohortA.cohortCode);
    const studentIdB = randomTestStudentId(cohortB.cohortCode);
    let adminId = "";
    let recordAId = "";
    let recordBId = "";

    try {
      await connectE2eDb();
      const [recordA, recordB] = await StudentRecordModel.create([
        {
          studentId: studentIdA,
          fullName: "E2E Cohort A Student",
          groupId: cohortA.groupId,
          status: "available",
          nickname: "A",
          rosterEmail: `student-a-${token}@ubu.ac.th`,
        },
        {
          studentId: studentIdB,
          fullName: "E2E Cohort B Student",
          groupId: cohortB.groupId,
          status: "available",
          nickname: "B",
          rosterEmail: `student-b-${token}@ubu.ac.th`,
        },
      ]);
      recordAId = String(recordA._id);
      recordBId = String(recordB._id);

      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E Cohort Students Group Admin",
        isGroupAdmin: true,
        cohortCode: cohortA.cohortCode,
        groupId: cohortA.groupId,
        studentRecordId: recordAId,
        status: "active",
      });
      await StudentRecordModel.updateOne(
        { _id: recordA._id },
        { $set: { status: "linked", linkedUserId: adminId } },
      );

      const response = await context.request.get(`/api/admin/${cohortA.cohortCode}/students`);
      expect(response.status()).toBe(200);
      const body = (await response.json()) as {
        students: Array<{
          studentId: string;
          fullName: string;
          nickname: string | null;
          rosterEmail: string | null;
          status: string;
          linkedUserId: string | null;
        }>;
      };
      expect(body.students.map((student) => student.studentId)).toEqual(
        [...body.students].map((student) => student.studentId).sort(),
      );
      expect(body.students).toHaveLength(1);
      expect(body.students[0]).toMatchObject({
        studentId: studentIdA,
        fullName: "E2E Cohort A Student",
        nickname: "A",
        rosterEmail: `student-a-${token}@ubu.ac.th`,
        status: "linked",
        linkedUserId: adminId,
      });

      const crossCohort = await context.request.get(`/api/admin/${cohortB.cohortCode}/students`);
      expect(crossCohort.status()).toBe(404);
      expect(await crossCohort.json()).toEqual({ error: "ไม่พบรายการ" });

      const anonymousContext = await context.browser().newContext({
        baseURL: process.env.APP_URL,
        storageState: { cookies: [], origins: [] },
      });
      try {
        const anonymous = await anonymousContext.request.get(
          `/api/admin/${cohortA.cohortCode}/students`,
          { maxRedirects: 0 },
        );
        expect([302, 307]).toContain(anonymous.status());
        expect(new URL(anonymous.headers().location ?? "", process.env.APP_URL).pathname).toBe("/");
      } finally {
        await anonymousContext.close();
      }
    } finally {
      await deleteMockUser(adminEmail);
      await connectE2eDb();
      const recordIds = [recordAId, recordBId].filter(Boolean);
      if (recordIds.length > 0) await StudentRecordModel.deleteMany({ _id: { $in: recordIds } });
      await CohortGroupModel.deleteMany({ _id: { $in: [cohortA.groupId, cohortB.groupId] } });
    }
  });
});
