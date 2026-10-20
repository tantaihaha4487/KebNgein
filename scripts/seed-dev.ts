import { dbConnect } from "@/lib/db/connect";
import { getSettings } from "@/lib/settings/get-settings";
import { AppSettingsModel, APP_SETTINGS_ID, CohortGroupModel } from "@/lib/db/models";

async function main() {
  await dbConnect();
  const existingSettings = await AppSettingsModel.exists({ _id: APP_SETTINGS_ID });
  const settings = await getSettings();
  console.log(existingSettings ? "System AppSettings already existed:" : "Created system AppSettings:", {
    currentAcademicYear: settings.currentAcademicYear,
    emailSendingEnabled: settings.emailSendingEnabled,
    ocrEnabled: settings.ocrEnabled,
  });

  const cohortCount = await CohortGroupModel.countDocuments();
  if (cohortCount === 0) {
    const cohort = await CohortGroupModel.create({ cohortCode: "66" });
    console.log(`Created sample cohort ${cohort.cohortCode} (${cohort._id}).`);
  } else {
    console.log(`Cohort groups already present (${cohortCount}); no sample cohort created.`);
  }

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
