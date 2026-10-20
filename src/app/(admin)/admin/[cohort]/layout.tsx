import { CohortBadge } from "@/components/cohort/cohort-badge";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { getSettings } from "@/lib/settings/get-settings";

export default async function CohortAdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ cohort: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort } = await requireCohortAdminPage(cohortCode);
  const settings = await getSettings();

  return (
    <>
      <div className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 pt-5">
        <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />
      </div>
      {children}
    </>
  );
}
