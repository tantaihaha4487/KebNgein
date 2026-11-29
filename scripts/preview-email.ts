import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { renderCollectionNoticeEmail, renderPaymentRejectedEmail, renderCreditAvailableEmail, renderAdminSlipSubmittedEmail } from "../src/lib/email/render-notification";
import { sendEmail } from "../src/lib/email/resend-client";

async function main() {
// Synthetic examples only: no database reads, queue processing, or payment mutations.
const sampleMemberName = "ตัวอย่าง สมาชิก";
const paymentUrl = new URL("/dashboard", process.env.APP_URL || "http://localhost:3000").href;
const email = renderCollectionNoticeEmail(
  { subject: "[ทดสอบดีไซน์] KebNgein: อีเมล HTML รูปแบบใหม่", body: "สวัสดี {memberName}\n\nนี่คืออีเมลตัวอย่างสำหรับดูดีไซน์ใหม่ของ KebNgein เท่านั้น ไม่ใช่รายการเรียกเก็บเงินจริง ไม่ต้องโอนเงินนะ\n\nสีและตัวอักษรคุมธีมเดียวกับแอป พร้อมสรุปยอดที่อ่านง่ายและปุ่มเปิดระบบ\n\nขอบคุณที่มาช่วยดูหน้าตาใหม่ของเก็บเงิน" },
  { memberName: sampleMemberName, collectionTitle: "ตัวอย่างค่ากิจกรรมของกลุ่ม", reason: "ตัวอย่างดีไซน์", dueDate: "2026-10-31T16:59:00.000Z", originalAmountSatang: 50000, balanceAppliedSatang: 5000, netAmountDueSatang: 45000, studentId: "ตัวอย่าง", paymentUrl },
  { promptPayId: "ตัวอย่างเท่านั้น ไม่ต้องโอนเงิน", appDisplayName: "KebNgein" }, null
);
const directory = resolve("artifacts/email-preview");
await mkdir(directory, { recursive: true });
const examples = {
  collection: email,
  rejected: renderPaymentRejectedEmail({ memberName: sampleMemberName, collectionTitle: "ค่ากิจกรรม", rejectionReason: "ภาพสลิปไม่ชัด กรุณาส่งภาพใหม่", paymentUrl }),
  credit: renderCreditAvailableEmail({ memberName: sampleMemberName, balanceSatang: 5000, openPayments: [{ collectionTitle: "ค่ากิจกรรม", netAmountDueSatang: 45000 }], paymentUrl }),
  admin: renderAdminSlipSubmittedEmail({ memberName: sampleMemberName, collectionTitle: "ค่ากิจกรรม", submittedPaidAmountSatang: 45000, reviewUrl: new URL("/admin/payments", paymentUrl).href }),
};
for (const [name, example] of Object.entries(examples)) {
  await writeFile(resolve(directory, `${name}.html`), example.html);
  await writeFile(resolve(directory, `${name}.txt`), example.text);
}
console.log(`Email previews: ${directory}`);
const args = process.argv.slice(2);
if (args.length) {
  if (args.length !== 2 || args[0] !== "--send" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args[1])) throw new Error("Usage: bun run email:preview [--send recipient@example.com]");
  const result = await sendEmail({ to: args[1], ...email });
  console.log(`Resend accepted test email: ${result.providerMessageId}`);
}

}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Email preview failed");
  process.exitCode = 1;
});
