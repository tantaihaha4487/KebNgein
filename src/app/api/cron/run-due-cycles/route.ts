import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";
import { createDeadline } from "@/lib/runtime/deadline";

/** Requirement §6.2/§13.3: Vercel Cron hits this on a schedule to run due recurring billing cycles. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const deadline = createDeadline();
  const result = await runDueCycles(null, deadline);
  // Safety net for collections whose last payment settled through a write path that
  // died before it could sync — completion is derived, so re-deriving it is free.
  const skippedForBudget = deadline.expired();
  const reconciled = skippedForBudget
    ? null
    : await reconcileCollectionStatuses({ deadline });

  return NextResponse.json({ ...result, reconciled, skippedForBudget });
}
