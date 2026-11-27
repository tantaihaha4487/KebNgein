import { apiAdminSystemBatchesPreviewHandlerMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { previewBatch } from "@/lib/batches/create-batch";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import { getCohortSettings, listCohorts } from "@/lib/cohorts";
import { renderEmailTemplate } from "@/lib/email/template";
import { formatDateTime } from "@/lib/format-date";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { getSettings } from "@/lib/settings/get-settings";
import { satangToBaht } from "@/lib/validation/amount";
import { maskPromptPayId } from "@/lib/validation/promptpay-id";
import { formatPaymentChannelsText, maskBankAccountNumber } from "@/lib/validation/bank-account";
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

    try {
      const preview = await previewBatch(parsed.value);
      const [cohorts, systemSettings] = await Promise.all([
        listCohorts({ includeArchived: true }),
        getSettings(),
      ]);
      const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
      const amountLabel = satangToBaht(parsed.value.amountPerMemberSatang).toFixed(2);

      const rows = await Promise.all(preview.cohorts.map(async (row) => {
        const cohort = cohortById.get(row.groupId);
        if (!cohort) throw new CohortServiceError(messages.notFoundError, 404);
        const cohortSettings = await getCohortSettings(row.groupId);
        const emailPreview = renderEmailTemplate(
          cohortSettings.emailTemplateSubject,
          cohortSettings.emailTemplateBody,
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
            promptPayId: cohortSettings.promptPayId
              ? maskPromptPayId(cohortSettings.promptPayId)
              : messages.promptPayId,
            paymentChannels: formatPaymentChannelsText(cohortSettings, { mask: true, emptyFallback: messages.promptPayId }),
            bankName: cohortSettings.bankName?.trim() || messages.promptPayId,
            bankAccountNumber: cohortSettings.bankAccountNumber
              ? maskBankAccountNumber(cohortSettings.bankAccountNumber)
              : messages.promptPayId,
            bankAccountName: cohortSettings.bankAccountName?.trim() || messages.promptPayId,
            appName: systemSettings.appDisplayName,
            cycleName: "",
            studentId: messages.studentId,
          }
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
      });
    } catch (error) {
      if (error instanceof CohortServiceError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  };
}
