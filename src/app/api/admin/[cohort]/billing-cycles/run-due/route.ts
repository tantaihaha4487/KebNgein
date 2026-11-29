import { apiAdminCohortBillingCyclesRunDueRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

type CohortGuard = typeof requireCohortAdminForRoute;

/** Requirement §13.4: manual fallback using the exact same logic as the cron route. */
export function createRunDueCyclesPost(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    let groupId: string;
    let cohortCode: string;
    try {
      const context = await guard(params);
      cohortCode = context.cohortCode;
      admin = context.user;
      groupId = context.groupId;
      if (context.cohort.status === "archived") {
        return NextResponse.json(
          { error: messages.error },
          { status: 409 }
        );
      }
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }

    const result = await runDueCycles(admin.id, { groupId });
    await reconcileCollectionStatuses({ groupId });
    const incomplete = result.skipped.filter(
      (item) => item.reason === "incomplete-collection"
    ).length;

    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "billing",
      action: "manual_run_due_cycles",
      entityType: "BillingCycle",
      metadata: {
        cyclesEvaluated: result.cyclesEvaluated,
        collectionsCreated: result.collectionsCreated,
        skipped: result.skipped.length,
        errors: result.errors.length,
      },
    });

    const url = publicUrl(`/admin/${cohortCode}/collections`, request);
    url.searchParams.set("ran", String(result.collectionsCreated));
    url.searchParams.set("evaluated", String(result.cyclesEvaluated));
    url.searchParams.set("incomplete", String(incomplete));
    return NextResponse.redirect(url, 303);
  };
}

export const POST = createRunDueCyclesPost();
