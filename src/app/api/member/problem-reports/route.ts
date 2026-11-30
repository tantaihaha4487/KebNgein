import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readNewReport } from "@/lib/problem-reports/screenshot-input";
import { problemReportScreenshotMessages as screenshotMessages } from "@/i18n/messages/th/common/problem-report-screenshots";
import { createMemberReport } from "@/lib/problem-reports/service";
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

  const input = await readNewReport(request);
  if ("error" in input) {
    const error = input.error === "invalidNew" ? messages.invalidNew : screenshotMessages[input.error];
    const tooLarge = input.error === "tooLarge" || input.error === "encodedTooLarge";
    return Response.json({ error }, { status: tooLarge ? 413 : 400 });
  }

  const id = await createMemberReport(user, input.input, input.screenshotBytes);
  if (!id) return Response.json({ error: messages.noPaymentAvailable }, { status: 404 });
  return Response.json({ id }, { status: 201 });
}
