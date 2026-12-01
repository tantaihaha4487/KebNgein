import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readNewReport } from "@/lib/problem-reports/screenshot-input";
import { problemReportScreenshotMessages as screenshotMessages } from "@/i18n/messages/th/common/problem-report-screenshots";
import { createMemberReport, getMemberReportUsage } from "@/lib/problem-reports/service";
import { REPORT_LIFETIME_LIMIT } from "@/lib/problem-reports/contract";
import { REPORT_SCREENSHOT_LIFETIME_MAX_BYTES } from "@/lib/problem-reports/screenshot-contract";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let user;
  try {
    user = await requireActiveMember();
  } catch (error) {
    if (error instanceof AuthorizationError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  if (!user.groupId || !user.studentRecordId) return Response.json({ error: messages.notFound }, { status: 404 });

  const usage = await getMemberReportUsage(user.id);
  if (usage.reportCount >= REPORT_LIFETIME_LIMIT) {
    return Response.json({ error: messages.reportQuota }, { status: 429 });
  }
  const input = await readNewReport(request, REPORT_SCREENSHOT_LIFETIME_MAX_BYTES - usage.screenshotBytes);
  if ("error" in input) {
    if (input.error === "screenshotQuota") {
      return Response.json({ error: messages.screenshotQuota }, { status: 429 });
    }
    const error = input.error === "invalidNew" ? messages.invalidNew : screenshotMessages[input.error];
    const tooLarge = input.error === "tooLarge" || input.error === "encodedTooLarge";
    return Response.json({ error }, { status: tooLarge ? 413 : 400 });
  }

  const result = await createMemberReport(user, input.input, input.screenshotBytes);
  if ("error" in result) {
    const status = result.error === "noPaymentAvailable" ? 404 : result.error === "reportUnavailable" ? 503 : 429;
    return Response.json({ error: messages[result.error] }, { status });
  }
  return Response.json(result, { status: 201 });
}
