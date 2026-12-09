/* eslint-disable @typescript-eslint/no-require-imports -- mongosh loads this file as a script. */
// Runs in mongosh. Prints a fingerprint of one database: per collection, the document count, a
// SHA-256 over every document in _id order (canonical Extended JSON, so types and field order
// count), and a SHA-256 over its index definitions. Two databases with the same fingerprint hold
// the same documents and indexes. With FINGERPRINT_EXPECTED set to a saved fingerprint, it fails
// and names the collections that differ.
const { createHash } = require("crypto");
const { readFileSync } = require("fs");
const { isDeepStrictEqual } = require("util");

const databaseName = process.env.FINGERPRINT_DATABASE || "KebNgein";
const expectedPath = process.env.FINGERPRINT_EXPECTED || "";
// Rate-limit counters change on every request and are not worth restoring exactly.
const excluded = new Set((process.env.FINGERPRINT_EXCLUDE ?? "rate_limits").split(",").filter(Boolean));
const database = db.getSiblingDB(databaseName);

function indexDigest(collection) {
  const kept = ["name", "key", "unique", "sparse", "partialFilterExpression", "expireAfterSeconds", "collation"];
  const specs = collection.getIndexes().map((spec) => {
    const picked = {};
    for (const field of kept) if (spec[field] !== undefined) picked[field] = spec[field];
    return EJSON.stringify(picked, { relaxed: false });
  }).sort();
  return createHash("sha256").update(specs.join("\n")).digest("hex");
}

async function documentDigest(collection) {
  const hash = createHash("sha256");
  let count = 0;
  const cursor = collection.find({}).sort({ _id: 1 }).batchSize(500);
  while (await cursor.hasNext()) {
    hash.update(EJSON.stringify(await cursor.next(), { relaxed: false }) + "\n");
    count++;
  }
  return { count, sha256: hash.digest("hex") };
}

// Cached balances are recomputable from the ledger; report how many users disagree with it.
function balanceCheck() {
  const names = database.getCollectionNames();
  if (!names.includes("users") || !names.includes("memberbalanceledgers")) return null;
  const sums = new Map();
  database.memberbalanceledgers.aggregate([
    { $group: { _id: "$userId", total: { $sum: "$amountDeltaSatang" } } },
  ]).forEach((row) => sums.set(String(row._id), row.total));
  let users = 0;
  let drift = 0;
  database.users.find({}, { balanceSatang: 1 }).forEach((user) => {
    users++;
    if (Number(user.balanceSatang ?? 0) !== Number(sums.get(String(user._id)) ?? 0)) drift++;
  });
  return { users, usersWithBalanceDrift: drift };
}

async function main() {
  const collections = {};
  const names = database.getCollectionInfos({ type: "collection" })
    .map((info) => info.name)
    .filter((name) => !name.startsWith("system.") && !excluded.has(name))
    .sort();
  for (const name of names) {
    const collection = database.getCollection(name);
    collections[name] = { ...(await documentDigest(collection)), indexes: indexDigest(collection) };
  }
  const measured = { version: 1, database: databaseName, collections, balances: balanceCheck() };

  if (expectedPath) {
    const expected = JSON.parse(readFileSync(expectedPath, "utf8"));
    if (!isDeepStrictEqual(measured, { ...expected, database: databaseName })) {
      const all = new Set([...Object.keys(expected.collections ?? {}), ...Object.keys(collections)]);
      const differing = [...all].filter((name) =>
        !isDeepStrictEqual(collections[name], expected.collections?.[name])).sort();
      throw Error("Fingerprint mismatch in: " + (differing.join(", ") || "balances") +
        "\nExpected: " + JSON.stringify(expected) + "\nActual: " + JSON.stringify(measured));
    }
  }
  print(JSON.stringify(measured));
}

main();
