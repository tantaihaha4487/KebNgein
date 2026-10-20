// TODO(phase1): delete once routes live under /admin/[cohort]
import type { Session } from "next-auth";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { requireAnyAdmin } from "@/lib/auth/session";
import { getCohortById, listCohorts, type CohortView } from "@/lib/cohorts";

export async function resolveLegacyAdminCohort(user: Session["user"]): Promise<CohortView> {
  if (user.isGroupAdmin && user.groupId) {
    const cohort = await getCohortById(user.groupId);
    if (cohort) return cohort;
  } else if (user.isSuperAdmin) {
    const [cohort] = await listCohorts();
    if (cohort) return cohort;
  }
  throw new AuthorizationError("ไม่พบรุ่นที่ดูแล", 404);
}

export async function requireLegacyAdminCohort() {
  const user = await requireAnyAdmin();
  const cohort = await resolveLegacyAdminCohort(user);
  return { user, cohort, groupId: String(cohort._id) };
}
