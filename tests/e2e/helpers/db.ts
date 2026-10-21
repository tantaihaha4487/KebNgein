import mongoose from "mongoose";
import { randomInt } from "node:crypto";
import {
  AuditLogModel,
  BillingCycleModel,
  CohortGroupModel,
  CollectionBatchModel,
  CollectionModel,
  MemberBalanceLedgerModel,
  NotificationJobModel,
  PaymentModel,
  SlipSubmissionModel,
  StudentRecordModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { deriveCohortCode } from "@/lib/cohorts";

/**
 * A standalone connection for E2E fixture setup/teardown — deliberately does
 * NOT reuse tests/setup/test-db.ts, whose disconnectTestDb() drops the whole
 * database. Fixture setup/teardown only touches scoped records. When the
 * sequential suite exhausts its isolated cohort-code slots, allocation may
 * reuse a cohort only after confirming it has no cohort-owned records.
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

const isolatedCohortCodes = Array.from({ length: 40 }, (_, index) => String(index + 60));
const recentlyAllocatedIsolatedCodes: string[] = [];

async function hasCohortFixtureData(groupId: mongoose.Types.ObjectId): Promise<boolean> {
  const records = await Promise.all([
    UserModel.exists({ groupId }),
    StudentRecordModel.exists({ groupId }),
    BillingCycleModel.exists({ groupId }),
    CollectionModel.exists({ groupId }),
    PaymentModel.exists({ groupId }),
    SlipSubmissionModel.exists({ groupId }),
    MemberBalanceLedgerModel.exists({ groupId }),
    NotificationJobModel.exists({ groupId }),
    TreasuryEntryModel.exists({ groupId }),
    AuditLogModel.exists({ groupId }),
    CollectionBatchModel.exists({ groupIds: groupId }),
  ]);
  return records.some(Boolean);
}

function rememberIsolatedCode(cohortCode: string): void {
  recentlyAllocatedIsolatedCodes.push(cohortCode);
  if (recentlyAllocatedIsolatedCodes.length > 4) recentlyAllocatedIsolatedCodes.shift();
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

/**
 * Creates a cohort slot for cross-cohort E2E scenarios. In a sequential run,
 * once all 40 two-digit slots have been used by earlier runs, an empty isolated
 * cohort can be reused after verifying it has no cohort-owned fixture records.
 */
export async function createRandomTestCohort(): Promise<{ cohortCode: string; groupId: string }> {
  await connectE2eDb();
  const shuffledCodes = [...isolatedCohortCodes];
  for (let index = shuffledCodes.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(0, index + 1);
    [shuffledCodes[index], shuffledCodes[swapIndex]] = [shuffledCodes[swapIndex], shuffledCodes[index]];
  }
  const existingCodes = new Set(
    await CohortGroupModel.distinct("cohortCode", { cohortCode: { $in: isolatedCohortCodes } })
  );
  for (const cohortCode of shuffledCodes.filter((code) => !existingCodes.has(code))) {
    try {
      const cohort = await CohortGroupModel.create({ cohortCode, status: "active" });
      rememberIsolatedCode(cohortCode);
      return { cohortCode, groupId: String(cohort._id) };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  // The requested workflow always runs E2E sequentially on this host. Recent
  // reservations keep multiple cohorts requested by the same test distinct;
  // existing records protect any cohort that a previous test did not clean up.
  for (const cohort of await CohortGroupModel.find({ cohortCode: { $in: isolatedCohortCodes } }).select("_id cohortCode").lean()) {
    const cohortCode = String(cohort.cohortCode);
    if (recentlyAllocatedIsolatedCodes.includes(cohortCode)) continue;
    if (await hasCohortFixtureData(cohort._id)) continue;

    await CohortGroupModel.updateOne(
      { _id: cohort._id },
      { $set: { status: "active" }, $unset: { archivedAt: 1, archivedBy: 1 } }
    );
    rememberIsolatedCode(cohortCode);
    return { cohortCode, groupId: String(cohort._id) };
  }

  throw new Error("No unused two-digit E2E cohort code is available");
}

/** Forces a cohort's status; ensureTestCohort only sets status when it inserts the cohort. */
export async function setTestCohortStatus(cohortCode: string, status: "active" | "archived"): Promise<void> {
  await connectE2eDb();
  await CohortGroupModel.updateOne({ cohortCode }, { $set: { status } });
}
