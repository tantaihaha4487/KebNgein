import { adminAdminCohortSettingsPageMessages as messages } from "@/i18n/messages/th/admin/app";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";
import { getCohortSettings } from "@/lib/cohorts";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";
import { satangToBaht } from "@/lib/validation/amount";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { formatCohortLabel } from "@/lib/cohorts/label";

export default async function AdminSettingsPage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { cohort } = await requireCohortAdminPage(cohortCode);
  const [systemSettings, cohortSettings] = await Promise.all([
    getSettings(),
    getCohortSettings(cohort._id),
  ]);

  const initial: SettingsFormValues = {
    promptPayId: cohortSettings.promptPayId ?? "",
    promptPayRecipientName: cohortSettings.promptPayRecipientName ?? "",
    bankName: cohortSettings.bankName ?? "",
    bankAccountNumber: cohortSettings.bankAccountNumber ?? "",
    bankAccountName: cohortSettings.bankAccountName ?? "",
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
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, systemSettings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage width="form">
      <AdminPageHeader
        scope={scope}
        title={messages.title}
        description={messages.saveDescription}
      />
      <SettingsForm initial={initial} cohortCode={cohortCode} />
    </AdminPage>
  );
}
