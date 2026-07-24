import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";
import { DEFAULT_DUE_IN_DAYS } from "@/lib/constants";

/** Requirement §13.2: create a recurring billing cycle. */
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const formData = await request.formData();
  const name = String(formData.get("name") ?? "").trim();
  const collectionTitleTemplate = String(formData.get("collectionTitleTemplate") ?? "").trim();
  const amountBaht = Number(formData.get("amountBaht"));
  const intervalDays = Number(formData.get("intervalDays"));
  const dueInDays = Number(formData.get("dueInDays") || DEFAULT_DUE_IN_DAYS);
  const startDateInput = String(formData.get("startDate") ?? "");
  const description = String(formData.get("description") ?? "").trim();

  const errorRedirect = (error: string) => {
    const url = new URL("/admin/billing-cycles", request.url);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!name) return errorRedirect("missing-name");
  if (!collectionTitleTemplate) return errorRedirect("missing-title-template");
  if (!isValidPositiveAmountBaht(amountBaht)) return errorRedirect("invalid-amount");
  if (!Number.isInteger(intervalDays) || intervalDays < 1) return errorRedirect("invalid-interval");
  if (!Number.isInteger(dueInDays) || dueInDays < 1) return errorRedirect("invalid-due-in-days");
  const startDate = new Date(startDateInput);
  if (Number.isNaN(startDate.getTime())) return errorRedirect("invalid-start-date");

  await dbConnect();
  const cycle = await BillingCycleModel.create({
    name,
    collectionTitleTemplate,
    amountSatang: bahtToSatang(amountBaht),
    intervalDays,
    startDate,
    dueInDays,
    description: description || null,
    active: true,
    nextRunAt: startDate,
    createdBy: admin.id,
  });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "billing",
    action: "created",
    entityType: "BillingCycle",
    entityId: cycle._id,
    metadata: { name, amountSatang: cycle.amountSatang, intervalDays },
  });

  return NextResponse.redirect(new URL("/admin/billing-cycles", request.url), 303);
}
