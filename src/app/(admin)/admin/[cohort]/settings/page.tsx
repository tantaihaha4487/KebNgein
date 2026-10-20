import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";
import { getCohortSettings } from "@/lib/cohorts";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";
import { satangToBaht } from "@/lib/validation/amount";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

export default async function AdminSettingsPage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { cohort } = await requireCohortAdminPage(cohortCode);
  const [systemSettings, cohortSettings] = await Promise.all([
    getSettings(),
    getCohortSettings(cohort._id),
  ]);

  const initial: SettingsFormValues = {
    promptPayId: cohortSettings.promptPayId ?? "",
    emailTemplateSubject: cohortSettings.emailTemplateSubject ?? "",
    emailTemplateBody: cohortSettings.emailTemplateBody ?? "",
    includeAdminsInCollections: Boolean(cohortSettings.includeAdminsInCollections),
    adminSlipEmailsEnabled: Boolean(cohortSettings.adminSlipEmailsEnabled),
    // Undefined on a settings doc written before this field existed — treat as instant,
    // matching both the schema default and the behaviour that install has today.
    sendCycleNoticesInstantly: cohortSettings.sendCycleNoticesInstantly !== false,
    defaultCycleSendTime: cohortSettings.defaultCycleSendTime ?? DEFAULT_CYCLE_SEND_TIME,
    defaultUrgentDueBehavior: cohortSettings.defaultUrgentDueBehavior === "tomorrow" ? "tomorrow" : "today",
    treasuryOpeningBalanceBaht: satangToBaht(cohortSettings.treasuryOpeningBalanceSatang ?? 0),
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-heading text-h2 text-foreground">ตั้งค่ารุ่น</h1>
        <CohortBadge cohort={cohort} currentAcademicYear={systemSettings.currentAcademicYear} />
      </div>
      <SettingsForm initial={initial} cohortCode={cohortCode} />
    </main>
  );
}
