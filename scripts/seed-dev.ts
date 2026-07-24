import { dbConnect } from "@/lib/db/connect";
import { getSettings } from "@/lib/settings/get-settings";

async function main() {
  await dbConnect();
  const settings = await getSettings();
  console.log("AppSettings ready:", {
    promptPayId: settings.promptPayId || "(not set)",
    emailSendingEnabled: settings.emailSendingEnabled,
    ocrEnabled: settings.ocrEnabled,
  });

  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  console.log(
    adminEmails.length
      ? `Bootstrap admin email(s): ${adminEmails.join(", ")} — sign in with Google to activate.`
      : "No ADMIN_EMAILS configured — set it in .env before first login."
  );

  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
