import { requireCohortAdmin } from "@/lib/auth/session";

export type CohortRouteParams = Promise<{ cohort: string }>;

/** Resolves the cohort segment and enforces the live cohort-admin boundary for API routes. */
export async function requireCohortAdminForRoute(params: CohortRouteParams) {
  const { cohort: cohortCode } = await params;
  const context = await requireCohortAdmin(cohortCode);
  return {
    ...context,
    cohortCode,
    groupId: String(context.cohort._id),
  };
}
