/* eslint-disable @typescript-eslint/no-require-imports -- mongosh loads this file as a script. */
// Runs in mongosh. Capture from quiescent source data immediately before the backup.
const { createHash } = require("crypto");
const { readFileSync } = require("fs");
const { isDeepStrictEqual } = require("util");

const database = db.getSiblingDB(process.env.RESTORE_DATABASE);
const expectedPath = process.env.RESTORE_EXPECTED_MANIFEST;
const appCollections = [
  "appsettings",
  "users",
  "cohortgroups",
  "collections",
  "payments",
  "slipsubmissions",
  "treasuryentries",
];

async function measureBucket(bucket) {
  const files = database.getCollection(bucket + ".files")
    .find({}, { length: 1, chunkSize: 1, filename: 1 }).sort({ _id: 1 });
  const chunks = database.getCollection(bucket + ".chunks")
    .find({}, { files_id: 1, n: 1, data: 1 }).sort({ files_id: 1, n: 1 });
  const hash = createHash("sha256");
  let fileCount = 0;
  let chunkCount = 0;
  let chunk = await chunks.hasNext() ? await chunks.next() : null;

  // Walk indexed cursors in parallel to keep memory bounded to one chunk.
  while (await files.hasNext()) {
    const file = await files.next();
    const id = EJSON.stringify(file._id);
    const length = Number(file.length);
    const chunkSize = Number(file.chunkSize);
    if (!Number.isSafeInteger(length) || length < 0 || !Number.isSafeInteger(chunkSize) || chunkSize < 1) {
      throw Error("Invalid GridFS file length or chunk size in " + bucket);
    }
    hash.update(JSON.stringify([id, file.filename, length, chunkSize]) + "\n");

    let remaining = length;
    for (let index = 0; remaining > 0; index++) {
      if (!chunk || EJSON.stringify(chunk.files_id) !== id || Number(chunk.n) !== index) {
        throw Error("Missing, out-of-order or orphan GridFS chunk in " + bucket);
      }
      const bytes = chunk.data.value();
      if (bytes.length !== Math.min(chunkSize, remaining)) {
        throw Error("Invalid GridFS chunk length in " + bucket);
      }
      hash.update(bytes);
      remaining -= bytes.length;
      chunkCount++;
      chunk = await chunks.hasNext() ? await chunks.next() : null;
    }
    fileCount++;
  }
  if (chunk) throw Error("Orphan GridFS chunk in " + bucket);
  return { files: fileCount, chunks: chunkCount, sha256: hash.digest("hex") };
}

async function main() {
  const collections = {};
  for (const name of appCollections) {
    collections[name] = await database.getCollection(name).countDocuments();
  }
  if (Object.values(collections).every(count => count === 0)) {
    throw Error("No KebNgein application documents found");
  }

  const measured = {
    version: 1,
    collections,
    gridfs: {
      slips: await measureBucket("slips"),
      receipts: await measureBucket("receipts"),
    },
  };

  if (expectedPath) {
    const expected = JSON.parse(readFileSync(expectedPath, "utf8"));
    if (!isDeepStrictEqual(measured, expected)) {
      throw Error("Restore manifest mismatch\nExpected: " + JSON.stringify(expected) +
        "\nActual: " + JSON.stringify(measured));
    }
  }

  print(JSON.stringify(measured));
}

main();
