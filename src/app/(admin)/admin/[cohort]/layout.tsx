import { requireCohortAdminPage } from "@/lib/auth/page-session";

export default async function CohortAdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ cohort: string }>;
}) {
  const { cohort: cohortCode } = await params;
  await requireCohortAdminPage(cohortCode);

  return children;
}
