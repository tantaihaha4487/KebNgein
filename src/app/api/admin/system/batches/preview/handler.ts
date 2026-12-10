import { apiAdminSystemBatchesPreviewHandlerMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { previewBatchWithDestinations } from "@/lib/batches/create-batch";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import { listCohorts } from "@/lib/cohorts";
import { formatDateTime } from "@/lib/format-date";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { renderDestinationEmailPreview } from "@/lib/payment-destination/email-preview";
import { getSettings } from "@/lib/settings/get-settings";
import { satangToBaht } from "@/lib/validation/amount";
import { systemServiceError } from "../../route-helpers";
import { parseBatchInput } from "../batch-input";

type PreviewPostDependencies = {
  authorize: typeof requireSuperAdmin;
};

/** Dependency entry point keeps the route authorization boundary directly unit-testable. */
export function createBatchPreviewPostHandler(
  overrides: Partial<PreviewPostDependencies> = {}
) {
  const authorize = overrides.authorize ?? requireSuperAdmin;

  return async function POST(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    try {
      await authorize();
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const parsed = parseBatchInput(bodyRead.value);
    if (!parsed.valid) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const source = parsed.value.paymentDestinationSource ?? "cohort";

    try {
      const preview = await previewBatchWithDestinations(parsed.value);
      const [cohorts, systemSettings] = await Promise.all([
        listCohorts({ includeArchived: true }),
        getSettings(),
      ]);
      const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
      const amountLabel = satangToBaht(parsed.value.amountPerMemberSatang).toFixed(2);

      const rows = await Promise.all(preview.cohorts.map(async (row) => {
        const cohort = cohortById.get(row.groupId);
        if (!cohort) throw new CohortServiceError(messages.notFoundError, 404);
        const emailPreview = await renderDestinationEmailPreview(
          row.groupId,
          { summary: row.paymentDestination, snapshot: preview.snapshots.get(row.groupId) ?? null },
          {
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
          },
        );

        return {
          ...row,
          cohort: {
            cohortCode: cohort.cohortCode,
            nickname: cohort.nickname,
            status: cohort.status,
          },
          emailPreview,
        };
      }));

      return NextResponse.json({
        cohorts: rows,
        amountPerMemberSatang: parsed.value.amountPerMemberSatang,
        grandTotalSatang: preview.grandTotalSatang,
        paymentDestinationSource: source,
        destinationHash: preview.destinationHash,
      });
    } catch (error) {
      const serviceError = systemServiceError(error);
      if (serviceError) return serviceError;
      throw error;
    }
  };
}
