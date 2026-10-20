import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";
import { getCohortSettings } from "@/lib/cohorts";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";
import { satangToBaht } from "@/lib/validation/amount";

export default async function AdminSettingsPage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { user: admin, cohort } = await requireCohortAdminPage(cohortCode);
  const [settings, cohortSettings] = await Promise.all([
    admin.isSuperAdmin ? getSettings() : Promise.resolve(null),
    getCohortSettings(cohort._id),
  ]);

  const initial: SettingsFormValues = {
    promptPayId: cohortSettings.promptPayId ?? "",
    emailTemplateSubject: cohortSettings.emailTemplateSubject ?? "",
    emailTemplateBody: cohortSettings.emailTemplateBody ?? "",
    includeAdminsInCollections: Boolean(cohortSettings.includeAdminsInCollections),
    adminSlipEmailsEnabled: Boolean(cohortSettings.adminSlipEmailsEnabled),
    emailSendingEnabled: Boolean(settings?.emailSendingEnabled),
    ocrEnabled: Boolean(settings?.ocrEnabled),
    autoCyclesEnabled: Boolean(settings?.automaticCyclesEnabled),
    // Undefined on a settings doc written before this field existed — treat as instant,
    // matching both the schema default and the behaviour that install has today.
    sendCycleNoticesInstantly: cohortSettings.sendCycleNoticesInstantly !== false,
    defaultCycleSendTime: cohortSettings.defaultCycleSendTime ?? DEFAULT_CYCLE_SEND_TIME,
    appDisplayName: settings?.appDisplayName ?? "KebNgein",
    treasuryOpeningBalanceBaht: satangToBaht(cohortSettings.treasuryOpeningBalanceSatang ?? 0),
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">ตั้งค่ารุ่น</h1>
      <SettingsForm initial={initial} isSuperAdmin={admin.isSuperAdmin} cohortCode={cohortCode} />
    </main>
  );
}
