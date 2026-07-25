import mongoose from "mongoose";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";

/**
 * Re-derives every collection's `completed` status from its payments. The write paths do
 * this automatically now, so this exists for rows that settled before the derivation
 * existed (or under a crashed request). Same logic the daily billing cron runs.
 */
async function main() {
  const result = await reconcileCollectionStatuses();
  console.log(
    `ตรวจสอบรายการเก็บเงิน ${result.evaluated} รายการ — ปิดรายการ ${result.completed} รายการ, เปิดใหม่ ${result.reopened} รายการ`
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
