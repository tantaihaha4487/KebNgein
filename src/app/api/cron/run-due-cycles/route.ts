import { NextResponse } from "next/server";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";

/** Requirement §6.2/§13.3: Vercel Cron hits this on a schedule to run due recurring billing cycles. */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runDueCycles(null);
  // Safety net for collections whose last payment settled through a write path that
  // died before it could sync — completion is derived, so re-deriving it is free.
  const reconciled = await reconcileCollectionStatuses();

  return NextResponse.json({ ...result, reconciled });
}
