import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { reconcileCollectionStatuses } from "@/lib/billing/collection-completion";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Requirement §13.4: manual fallback using the exact same logic as the cron route. */
export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const result = await runDueCycles(admin.id);
  await reconcileCollectionStatuses();
  const incomplete = result.skipped.filter(
    (item) => item.reason === "incomplete-collection"
  ).length;

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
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

  const url = new URL("/admin/collections", request.url);
  url.searchParams.set("ran", String(result.collectionsCreated));
  url.searchParams.set("evaluated", String(result.cyclesEvaluated));
  url.searchParams.set("incomplete", String(incomplete));
  return NextResponse.redirect(url, 303);
}
