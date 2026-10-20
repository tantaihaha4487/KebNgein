import mongoose from "mongoose";
import { randomInt } from "node:crypto";
import { CohortGroupModel } from "@/lib/db/models";
import { deriveCohortCode } from "@/lib/cohorts";

/**
 * A standalone connection for E2E fixture setup/teardown — deliberately does
 * NOT reuse tests/setup/test-db.ts, whose disconnectTestDb() drops the whole
 * database. Playwright workers can run multiple spec files (and the desktop
 * + mobile projects run the same specs concurrently against the shared test
 * DB), so this helper only ever touches the specific documents a test
 * created, never the whole collection/database.
 */
let connection: Promise<typeof mongoose> | null = null;

export function assertSafeTestUri(uri: string | undefined): asserts uri is string {
  if (!uri) {
    throw new Error("MONGODB_TEST_URI is not set — required for E2E DB fixtures.");
  }
  const dbName = uri.split("?")[0].split("/").pop() ?? "";
  if (!/test/i.test(dbName)) {
    throw new Error(`Refusing to connect E2E DB fixture helper to a non-test database ("${dbName}").`);
  }
}

export async function connectE2eDb(): Promise<typeof mongoose> {
  if (!connection) {
    const uri = process.env.MONGODB_TEST_URI;
    assertSafeTestUri(uri);
    connection = mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  }
  return connection;
}

/** Returns an 11-digit student ID whose prefix is a valid, randomized cohort code. */
export function randomTestStudentId(cohortCode = randomTestCohortCode()): string {
  if (!/^\d{2}$/.test(cohortCode)) throw new Error(`Invalid E2E cohort code: ${cohortCode}`);
  return `${cohortCode}${Array.from({ length: 9 }, () => randomInt(0, 10)).join("")}`;
}

/**
 * Shared-cohort specs draw from 10–59; createRandomTestCohort() owns 60–99 exclusively.
 * Otherwise a shared spec's fixture upsert can land in a cross-cohort scenario's cohort
 * mid-run (e.g. adding an eligible member to a batch target), which only shows up when
 * the full parallel suite runs.
 */
export function randomTestCohortCode(): string {
  return String(randomInt(10, 60));
}

function randomIsolatedCohortCode(): string {
  return String(randomInt(60, 100));
}

/**
 * Ensures the student-ID cohort exists in the isolated E2E database. Upsert-by-code
 * lets parallel browser projects safely converge on the same two-digit cohort if their
 * randomized IDs happen to share a prefix.
 */
export async function ensureTestCohortForStudentId(studentId: string): Promise<string> {
  return ensureTestCohort(deriveCohortCode(studentId));
}

export async function ensureTestCohort(
  cohortCode: string,
  /** Omit to leave an existing cohort's status alone (a parallel spec may have archived it). */
  status?: "active" | "archived"
): Promise<string> {
  if (!/^\d{2}$/.test(cohortCode)) throw new Error(`Invalid E2E cohort code: ${cohortCode}`);
  await connectE2eDb();

  let cohort;
  try {
    cohort = await CohortGroupModel.findOneAndUpdate(
      { cohortCode },
      { $setOnInsert: { cohortCode, status: status ?? "active" } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    ).lean();
  } catch (error) {
    // A parallel upsert may lose the unique cohortCode race; read the winning row.
    if ((error as { code?: number }).code !== 11000) throw error;
    cohort = await CohortGroupModel.findOne({ cohortCode }).lean();
  }
  if (!cohort) throw new Error(`Could not create E2E cohort ${cohortCode}`);

  if (status !== undefined && cohort.status !== status) {
    const update = status === "archived"
      ? { $set: { status, archivedAt: new Date(), archivedBy: null } }
      : { $set: { status }, $unset: { archivedAt: 1, archivedBy: 1 } };
    await CohortGroupModel.updateOne({ _id: cohort._id }, update);
  }
  return String(cohort._id);
}

/** Creates a fresh cohort code for cross-cohort E2E scenarios. */
export async function createRandomTestCohort(): Promise<{ cohortCode: string; groupId: string }> {
  await connectE2eDb();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const cohortCode = randomIsolatedCohortCode();
    if (await CohortGroupModel.exists({ cohortCode })) continue;
    try {
      const cohort = await CohortGroupModel.create({ cohortCode, status: "active" });
      return { cohortCode, groupId: String(cohort._id) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  throw new Error("No unused two-digit E2E cohort code is available");
}

/** Forces a cohort's status; ensureTestCohort only sets status when it inserts the cohort. */
export async function setTestCohortStatus(cohortCode: string, status: "active" | "archived"): Promise<void> {
  await connectE2eDb();
  await CohortGroupModel.updateOne({ cohortCode }, { $set: { status } });
}
