import mongoose from "mongoose";
import { recomputeDetectedBalanceDrift } from "@/lib/balance/detect-balance-drift";

async function main() {
  const result = await recomputeDetectedBalanceDrift();
  console.log(
    `พบยอดคงเหลือไม่ตรงกัน ${result.detected} รายการ — คำนวณใหม่ ${result.repaired} รายการ`
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
