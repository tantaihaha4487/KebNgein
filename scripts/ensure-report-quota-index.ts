import mongoose from "mongoose";
import { provisionProblemReportQuotaIndex, verifyProblemReportQuotaIndex } from "@/lib/problem-reports/quota-index";

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
    throw new Error("Usage: bun run db:report-quota-index [--apply]");
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(process.env.MONGODB_URI, {
    autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000,
  });
  if (args[0] === "--apply") await provisionProblemReportQuotaIndex();
  await verifyProblemReportQuotaIndex();
  console.log("Verified the unique problem report quota index.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "<redacted-uri>") : "Index check failed");
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
