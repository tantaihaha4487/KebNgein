import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";
import { createDeadline } from "@/lib/runtime/deadline";
import { recoverPendingBalanceEntries } from "@/lib/balance/ledger";
import { recoverPendingApprovals } from "@/lib/billing/approve-payment";
import { detectAndAuditBalanceDrift } from "@/lib/balance/detect-balance-drift";

/** Requirement §6.2/§13.3: The server scheduler calls this route to run due recurring billing cycles. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const deadline = createDeadline();
  const recoveredBalances = await recoverPendingBalanceEntries(deadline);
  const recoveredApprovals = await recoverPendingApprovals(deadline);
  const result = await runDueCycles(null, { deadline });
  // Safety net for collections whose last payment settled through a write path that
  // died before it could sync — completion is derived, so re-deriving it is free.
  const reconciled = deadline.expired()
    ? null
    : await reconcileCollectionStatuses({ deadline });
  const detectedDrift = deadline.expired()
    ? null
    : await detectAndAuditBalanceDrift();
  const skippedForBudget = deadline.expired();

  return NextResponse.json({
    ...result,
    recoveredBalances,
    recoveredApprovals,
    reconciled,
    detectedDrift,
    skippedForBudget,
  });
}
