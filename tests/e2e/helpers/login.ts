import type { BrowserContext } from "@playwright/test";
import type { UserStatus } from "@/lib/constants";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, ensureTestCohort, randomTestStudentId } from "./db";

/**
 * Mints a real Auth.js session by POSTing to the test-only mock-login route
 * (gated by src/lib/auth/mock-auth.ts — 404s outside test env) and lets it
 * set the session cookie. `context.request` shares its cookie jar with the
 * browser context it belongs to, so no manual cookie parsing/injection is
 * needed — subsequent page.goto() calls in this context are authenticated.
 *
 * Returns the upserted user's id, for tests that need to hit a
 * `/api/admin/.../[userId]/...` route against the account they just signed in as.
 */
export async function loginAs(
  context: BrowserContext,
  options: {
    email: string;
    name?: string;
    status?: UserStatus;
    studentRecordId?: string | null;
    isSuperAdmin?: boolean;
    isGroupAdmin?: boolean;
    cohortCode?: string;
    groupId?: string;
  }
): Promise<string> {
  const email = options.email.toLowerCase();
  await connectE2eDb();
  const existingUser = await UserModel.findOne({ email, isMockUser: true }).lean();
  const hasExplicitStudentRecord = Object.prototype.hasOwnProperty.call(options, "studentRecordId");
  const studentRecordId = hasExplicitStudentRecord
    ? options.studentRecordId ?? null
    : existingUser?.studentRecordId
      ? String(existingUser.studentRecordId)
      : null;
  const linkedRecord = studentRecordId
    ? await StudentRecordModel.findById(studentRecordId, { groupId: 1 }).lean()
    : null;
  const recordCohort = linkedRecord?.groupId
    ? await CohortGroupModel.findById(linkedRecord.groupId, { _id: 1, cohortCode: 1 }).lean()
    : null;
  const cohortCode = options.cohortCode ?? recordCohort?.cohortCode;
  const groupId = options.groupId ?? (cohortCode
    ? await ensureTestCohort(cohortCode)
    : linkedRecord?.groupId
      ? String(linkedRecord.groupId)
      : existingUser?.groupId
        ? String(existingUser.groupId)
        : await ensureTestCohort(randomTestStudentId().slice(0, 2)));
  const isSuperAdmin = options.isSuperAdmin ?? false;
  const isGroupAdmin = options.isGroupAdmin ?? false;
  const status = options.status ?? "active";

  const response = await context.request.post("/api/auth/mock-login", {
    data: {
      email,
      name: options.name ?? "Mock User",
      role: isSuperAdmin ? "admin" : "member",
      status,
      studentRecordId,
    },
  });
  if (!response.ok()) {
    throw new Error(`mock-login failed: ${response.status()} ${await response.text()}`);
  }
  const body = (await response.json()) as { userId: string };

  let effectiveStudentRecordId = studentRecordId;
  if (isGroupAdmin && status === "active" && !effectiveStudentRecordId) {
    const cohort = cohortCode
      ? { cohortCode }
      : await CohortGroupModel.findById(groupId, { cohortCode: 1 }).lean();
    if (!cohort?.cohortCode) throw new Error("Group-admin fixture must have a cohort");
    const record = await StudentRecordModel.create({
      studentId: randomTestStudentId(cohort.cohortCode),
      fullName: options.name ?? "E2E Group Admin",
      groupId,
      status: "linked",
      linkedUserId: body.userId,
    });
    effectiveStudentRecordId = String(record._id);
  }

  // The test-only route still accepts the old role-shaped payload. Apply the current
  // cohort flags after it mints the cookie, then refresh claims from this isolated DB.
  await UserModel.updateOne(
    { _id: body.userId, isMockUser: true },
    {
      $set: {
        groupId,
        isSuperAdmin,
        superAdminSource: isSuperAdmin ? "ui" : null,
        isGroupAdmin,
        status,
        studentRecordId: effectiveStudentRecordId,
      },
    }
  );
  const refreshed = await context.request.get("/api/auth/refresh", { maxRedirects: 0 });
  if (refreshed.status() !== 307 && refreshed.status() !== 308) {
    throw new Error(`mock-login session refresh failed: ${refreshed.status()} ${await refreshed.text()}`);
  }
  return body.userId;
}
