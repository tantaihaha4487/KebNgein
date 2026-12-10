import mongoose from "mongoose";
import { randomInt, randomUUID } from "node:crypto";
import type { Collection, Document } from "mongodb";
import { test } from "@playwright/test";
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
 * Shared-cohort specs draw from 10–59; createRandomTestCohort() owns 00–09 and 60–99.
 * The extra ten isolated slots cover both Playwright projects sharing one test database.
 * Otherwise a shared spec's fixture upsert can land in a cross-cohort scenario's cohort
 * mid-run (e.g. adding an eligible member to a batch target), which only shows up when
 * the full parallel suite runs.
 */
export function randomTestCohortCode(): string {
  return String(randomInt(10, 60));
}

const isolatedCohortCodes = [
  ...Array.from({ length: 10 }, (_, index) => String(index).padStart(2, "0")),
  ...Array.from({ length: 40 }, (_, index) => String(index + 60)),
];
const recentlyAllocatedIsolatedCodes: string[] = [];
const RESERVATION_LEASE_MS = 6 * 60 * 60 * 1000;
type CohortReservation = Document & { _id: string; ownerToken: string; expiresAt: Date };
const heldIsolatedCodeReservations = new Map<string, string>();

export function registerTestCohortReservationCleanup(): void {
  test.afterEach(async () => {
    const reservations = [...heldIsolatedCodeReservations.entries()];
    heldIsolatedCodeReservations.clear();
    await Promise.all(reservations.map(([cohortCode, ownerToken]) => releaseIsolatedCode(cohortCode, ownerToken)));
  });
}

function getCohortReservations(): Collection<CohortReservation> {
  return mongoose.connection.collection("e2eCohortReservations") as unknown as Collection<CohortReservation>;
}

/** Atomically leases a cohort code across Playwright workers without deleting fixture data. */
async function reserveIsolatedCode(cohortCode: string): Promise<string | null> {
  const now = new Date();
  const ownerToken = randomUUID();
  const expiresAt = new Date(now.getTime() + RESERVATION_LEASE_MS);
  const reservations = getCohortReservations();

  try {
    const result = await reservations.updateOne(
      {
        _id: cohortCode,
        $or: [
          { expiresAt: { $lte: now } },
          { expiresAt: { $exists: false } },
        ],
      },
      { $set: { ownerToken, expiresAt } },
      { upsert: true },
    );
    return result.matchedCount === 1 || result.upsertedCount === 1 ? ownerToken : null;
  } catch (error) {
    // Another worker either owns the live lease or won the initial upsert.
    if ((error as { code?: number }).code === 11000) return null;
    throw error;
  }
}

async function releaseIsolatedCode(cohortCode: string, ownerToken: string): Promise<void> {
  await getCohortReservations().updateOne(
    { _id: cohortCode, ownerToken },
    { $set: { expiresAt: new Date(0) } },
  );
  if (heldIsolatedCodeReservations.get(cohortCode) === ownerToken) {
    heldIsolatedCodeReservations.delete(cohortCode);
  }
}

function holdIsolatedCode(cohortCode: string, ownerToken: string): void {
  heldIsolatedCodeReservations.set(cohortCode, ownerToken);
}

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
 * Creates a cohort slot for cross-cohort E2E scenarios. When all isolated two-digit
 * slots exist, only an empty cohort protected by a database-backed lease can be reused.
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
    const ownerToken = await reserveIsolatedCode(cohortCode);
    if (!ownerToken) continue;
    try {
      const cohort = await CohortGroupModel.create({ cohortCode, status: "active" });
      holdIsolatedCode(cohortCode, ownerToken);
      rememberIsolatedCode(cohortCode);
      return { cohortCode, groupId: String(cohort._id) };
    } catch (error) {
      await releaseIsolatedCode(cohortCode, ownerToken);
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  // Recent in-process allocations keep one test's cohorts distinct. The unique
  // lease document coordinates fallback reuse across worker processes.
  for (const cohort of await CohortGroupModel.find({ cohortCode: { $in: isolatedCohortCodes } }).select("_id cohortCode").lean()) {
    const cohortCode = String(cohort.cohortCode);
    if (recentlyAllocatedIsolatedCodes.includes(cohortCode)) continue;
    if (await hasCohortFixtureData(cohort._id)) continue;

    const ownerToken = await reserveIsolatedCode(cohortCode);
    if (!ownerToken) continue;
    holdIsolatedCode(cohortCode, ownerToken);
    if (await hasCohortFixtureData(cohort._id)) {
      await releaseIsolatedCode(cohortCode, ownerToken);
      continue;
    }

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

// Older issuance scenarios only need a valid destination to reach the billing flow.
export async function seedTestReceivingAccount(cohortCode: string): Promise<() => Promise<void>> {
  const groupId = await ensureTestCohort(cohortCode);
  const current = await CohortGroupModel.findById(groupId).select("settings").lean();
  if (!current) throw new Error("Expected a test cohort");

  const values = {
    promptPayEnabled: false,
    bankTransferEnabled: true,
    bankName: "ธนาคารกสิกรไทย",
    bankAccountNumber: "1234567890",
    bankAccountName: "บัญชีทดสอบ",
  } as const;
  const keys = Object.keys(values) as Array<keyof typeof values>;
  await CohortGroupModel.updateOne(
    { _id: groupId },
    { $set: Object.fromEntries(keys.map((key) => [`settings.${key}`, values[key]])) },
  );
  return async () => {
    const previous = keys.map((key) => [`settings.${key}`, current.settings?.[key]] as const);
    await CohortGroupModel.updateOne({ _id: groupId }, {
      $set: Object.fromEntries(previous.filter(([, value]) => value !== undefined)),
      $unset: Object.fromEntries(previous.filter(([, value]) => value === undefined).map(([key]) => [key, 1])),
    });
  };
}
