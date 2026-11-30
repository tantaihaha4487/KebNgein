import mongoose from "mongoose";
import { parseBackfillArgs, runSlipTransactionBackfill } from "@/lib/billing/backfill-slip-transactions";

async function main() {
  const options = parseBackfillArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  // A dry run must also avoid Mongoose's implicit collection and index creation.
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000 });
  const summary = await runSlipTransactionBackfill(options, {
    onDuplicate: (duplicate) => console.log(JSON.stringify(duplicate)),
  });
  console.log(JSON.stringify(summary));
}

main()
  .catch((error: unknown) => {
    // Operators need the message to fix the problem and rerun. Redact any connection
    // string a driver error might echo, since it can carry database credentials.
    const detail = error instanceof Error
      ? `${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "<redacted-uri>")}`
      : "Unknown error";
    console.error(`Slip transaction backfill did not finish. ${detail}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
