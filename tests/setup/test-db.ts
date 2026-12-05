import mongoose from "mongoose";
import { provisionProblemReportQuotaIndex } from "@/lib/problem-reports/quota-index";
import { CohortGroupModel } from "@/lib/db/models";

export const TEST_GROUP_ID = new mongoose.Types.ObjectId("000000000000000000000065");

/**
 * Refuses to run against anything that doesn't look like a dedicated test database.
 * This is the safety net required by requirement §30.1/§30.3: DB tests must never
 * touch dev/prod data even if MONGODB_TEST_URI is misconfigured.
 */
function assertSafeTestUri(uri: string | undefined): asserts uri is string {
  if (!uri) {
    throw new Error(
      "MONGODB_TEST_URI is not set. Tests must not run without a dedicated test database."
    );
  }
  if (uri === process.env.MONGODB_URI) {
    throw new Error(
      "MONGODB_TEST_URI must not be identical to MONGODB_URI — refusing to risk running tests against the dev/prod database."
    );
  }
  const dbName = uri.split("?")[0].split("/").pop() ?? "";
  if (!/test/i.test(dbName)) {
    throw new Error(
      `MONGODB_TEST_URI database name ("${dbName}") does not look like a test database ` +
        `(expected it to contain "test"). Refusing to connect.`
    );
  }
}

let connected = false;

export async function connectTestDb(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_TEST_URI;
  assertSafeTestUri(uri);
  if (!connected) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    connected = true;
    await provisionProblemReportQuotaIndex();
  }
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    { $setOnInsert: { _id: TEST_GROUP_ID, cohortCode: "65" } },
    { upsert: true }
  );
  return mongoose;
}

export async function disconnectTestDb(): Promise<void> {
  if (connected) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    connected = false;
  }
}

export async function clearCollections(...collectionNames: string[]): Promise<void> {
  for (const name of collectionNames) {
    const collection = mongoose.connection.collections[name];
    if (collection) await collection.deleteMany({});
  }
}
