import { authCohortAuthorizationMessages as messages } from "@/i18n/messages/th/auth/auth";

import type { Session } from "next-auth";
import type { CohortView } from "@/lib/cohorts";
import { AuthorizationError } from "@/lib/auth/authorization-error";

/** Shared live-claim decision for cohort guards; denial intentionally looks like not-found. */
export function assertCohortAdminAccess(
  user: Session["user"],
  cohort: CohortView | null
): asserts cohort is CohortView {
  if (
    user.status !== "active" || !cohort ||
    (!user.isSuperAdmin && !(user.isGroupAdmin && user.groupId === String(cohort._id)))
  ) {
    throw new AuthorizationError(messages.notFoundError, 404);
  }
}
