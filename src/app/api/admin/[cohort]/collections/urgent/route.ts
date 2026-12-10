import { apiAdminCohortCollectionsUrgentRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { createCollectionWithPayments, NoEligibleMembersError } from "@/lib/billing/create-collection";
import { validateUrgentCollectionInput } from "@/lib/billing/validate-urgent-collection-input";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { checkDestinationConfirmation, parseDestinationRequest } from "@/lib/payment-destination/request";
import { computeDestinationHash, loadIssuanceDestination } from "@/lib/payment-destination/server";

type CohortGuard = typeof requireCohortAdminForRoute;

/** Requirement §14.3: create the urgent collection after admin confirmation. */
export function createUrgentCollectionPost(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    let groupId: string;
    try {
      const context = await guard(params);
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

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const body = bodyRead.value;
    const parsed = validateUrgentCollectionInput(body);
    if (!parsed.valid) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const destinationRequest = parseDestinationRequest(body);
    if (!destinationRequest.valid) {
      return NextResponse.json({ error: destinationRequest.error }, { status: 400 });
    }

    // Re-read the live destination: it must still be usable and match what the preview showed.
    const destination = await loadIssuanceDestination(groupId, destinationRequest.value.paymentDestinationSource);
    const confirmation = checkDestinationConfirmation(
      destination.snapshot ? computeDestinationHash([{ groupId, snapshot: destination.snapshot }]) : null,
      destinationRequest.value.destinationHash,
    );
    if (!confirmation.ok) {
      return NextResponse.json({ error: confirmation.error, code: confirmation.code }, { status: 409 });
    }

    let result;
    try {
      result = await createCollectionWithPayments({
        groupId,
        type: "urgent",
        title: parsed.value.title,
        reason: parsed.value.reason,
        amountPerMemberSatang: parsed.value.amountSatang,
        dueDate: parsed.value.dueDate,
        createdBy: admin.id,
        paymentDestination: destination.snapshot,
      });
    } catch (err) {
      if (err instanceof NoEligibleMembersError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }

    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "collection",
      action: "created",
      entityType: "Collection",
      entityId: result.collectionId,
      metadata: {
        type: "urgent",
        memberCount: result.memberCount,
        paidByCreditCount: result.paidByCreditCount,
        notificationsQueued: result.notificationsQueued,
        totalOriginalAmountSatang: result.totalOriginalAmountSatang,
        paymentDestinationSource: destination.summary.source,
        paymentChannels: destination.summary.channels,
      },
    });

    return NextResponse.json({ ok: true, ...result, paymentDestination: destination.summary });
  };
}

export const POST = createUrgentCollectionPost();
