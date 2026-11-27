import { apiAdminCohortTreasuryEntriesEntryIdVoidRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { writeAuditLog } from "@/lib/audit/log";
import { voidTreasuryEntry } from "@/lib/treasury/entries";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ cohort: string; entryId: string }> }
) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { entryId } = await params;
  if (!mongoose.isValidObjectId(entryId)) {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value;

  const voidReason = typeof body.voidReason === "string" ? body.voidReason.trim() : "";
  if (!voidReason) {
    return NextResponse.json({ error: messages.pleaseError }, { status: 400 });
  }

  const entry = await voidTreasuryEntry(groupId, entryId, { id: admin.id }, voidReason);
  if (!entry) {
    return NextResponse.json({ error: messages.error2 }, { status: 409 });
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "treasury",
    action: "entry_voided",
    entityType: "TreasuryEntry",
    entityId: String(entry._id),
    metadata: {
      entryType: entry.entryType,
      amountSatang: entry.amountSatang,
      title: entry.title,
    },
  });

  return NextResponse.json({ ok: true });
}
