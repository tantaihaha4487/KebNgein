import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Requirement §13.5: pause/resume a billing cycle — always audited. */
export async function POST(request: Request, { params }: { params: Promise<{ billingCycleId: string }> }) {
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

  const { billingCycleId } = await params;

  await dbConnect();
  const cycle = await BillingCycleModel.findById(billingCycleId);
  if (!cycle) {
    const url = new URL("/admin/collections", request.url);
    url.searchParams.set("error", "not-found");
    return NextResponse.redirect(url, 303);
  }

  cycle.active = !cycle.active;
  await cycle.save();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "billing",
    action: cycle.active ? "resumed" : "paused",
    entityType: "BillingCycle",
    entityId: cycle._id,
    metadata: { name: cycle.name },
  });

  return NextResponse.redirect(new URL("/admin/collections", request.url), 303);
}
