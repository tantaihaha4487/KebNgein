import mongoose from "mongoose";
import { redactMongoUri } from "@/lib/db/mongo-uri";

async function checkUri(label: string, uri: string | undefined) {
  if (!uri) {
    console.log(`  ${label}: NOT SET`);
    return false;
  }
  const safeUri = redactMongoUri(uri);
  try {
    const conn = await mongoose.createConnection(uri, {
      serverSelectionTimeoutMS: 3000,
    }).asPromise();
    await conn.close();
    console.log(`  ${label}: OK (${safeUri})`);
    return true;
  } catch (err) {
    console.log(`  ${label}: FAILED (${safeUri})`);
    console.log("    Connection details omitted.");
    return false;
  }
}

async function main() {
  console.log("Checking MongoDB connectivity...\n");
  const devOk = await checkUri("MONGODB_URI     ", process.env.MONGODB_URI);
  const testOk = await checkUri("MONGODB_TEST_URI", process.env.MONGODB_TEST_URI);

  if (!devOk || !testOk) {
    console.log(`
MongoDB is not reachable. This app requires a running mongod instance for local dev.

If you haven't installed MongoDB yet:
  sudo apt update
  sudo apt install -y mongodb  # or mongodb-org per MongoDB's official apt repo
  sudo systemctl enable --now mongod

Then verify it's listening:
  mongosh --eval "db.runCommand({ ping: 1 })"

MONGODB_URI and MONGODB_TEST_URI must point at two DIFFERENT databases
(e.g. mongodb://127.0.0.1:27017/KebNgein and mongodb://127.0.0.1:27017/KebNgein_test).
`);
    process.exit(1);
  }

  console.log("\nMongoDB connectivity OK.");
  process.exit(0);
}

main();
