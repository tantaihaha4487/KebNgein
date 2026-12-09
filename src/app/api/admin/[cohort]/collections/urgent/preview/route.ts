import { apiAdminCohortCollectionsUrgentPreviewRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { validateUrgentCollectionInput } from "@/lib/billing/validate-urgent-collection-input";
import { getSettings } from "@/lib/settings/get-settings";
import { satangToBaht } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { parseDestinationRequest } from "@/lib/payment-destination/request";
import { computeDestinationHash, loadIssuanceDestination } from "@/lib/payment-destination/server";
import { renderDestinationEmailPreview } from "@/lib/payment-destination/email-preview";

type CohortGuard = typeof requireCohortAdminForRoute;

/** Requirement §14.2: confirmation summary — member count, total, due date, reason, email preview. */
export function createUrgentCollectionPreviewPost(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let groupId: string;
    try {
      const context = await guard(params);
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

    const [members, systemSettings, destination] = await Promise.all([
      getEligibleMembers(groupId), getSettings(),
      loadIssuanceDestination(groupId, destinationRequest.value.paymentDestinationSource),
    ]);

    const amountLabel = satangToBaht(parsed.value.amountSatang).toFixed(2);
    const emailPreview = await renderDestinationEmailPreview(groupId, destination, {
      memberName: messages.memberName,
      amount: amountLabel,
      originalAmount: amountLabel,
      creditApplied: messages.creditApplied,
      carriedDebt: messages.carriedDebt,
      balanceApplied: messages.balanceApplied,
      netAmountDue: messages.balanceApplied,
      collectionTitle: parsed.value.title,
      reason: parsed.value.reason,
      dueDate: formatDateTime(parsed.value.dueDate),
      paymentUrl: messages.paymentUrl,
      appName: systemSettings.appDisplayName,
      cycleName: "",
      studentId: messages.studentId,
    });

    return NextResponse.json({
      memberCount: members.length,
      totalAmountSatang: parsed.value.amountSatang * members.length,
      emailPreview,
      paymentDestination: destination.summary,
      destinationHash: destination.snapshot
        ? computeDestinationHash([{ groupId, snapshot: destination.snapshot }])
        : null,
    });
  };
}

export const POST = createUrgentCollectionPreviewPost();
