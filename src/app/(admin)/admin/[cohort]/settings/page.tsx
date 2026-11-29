import { adminAdminCohortSettingsPageMessages as messages } from "@/i18n/messages/th/admin/app";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";
import { getEditableCohortSettings, toCohortSettingsFormValues } from "@/lib/cohorts";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { formatCohortLabel } from "@/lib/cohorts/label";

export default async function AdminSettingsPage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { cohort } = await requireCohortAdminPage(cohortCode);
  const [systemSettings, cohortSettings] = await Promise.all([
    getSettings(),
    getEditableCohortSettings(cohort._id),
  ]);

  const initial: SettingsFormValues = toCohortSettingsFormValues(cohortSettings);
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
      <SettingsForm initial={initial} cohortCode={cohortCode} appDisplayName={systemSettings.appDisplayName} />
    </AdminPage>
  );
}
