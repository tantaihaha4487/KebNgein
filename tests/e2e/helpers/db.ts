import mongoose from "mongoose";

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
