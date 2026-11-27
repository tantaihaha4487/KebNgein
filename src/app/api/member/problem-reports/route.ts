import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { createReportInput, readReportJson } from "@/lib/problem-reports/input";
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

  const input = createReportInput.safeParse(await readReportJson(request));
  if (!input.success) return Response.json({ error: messages.invalidNew }, { status: 400 });

  const id = await createMemberReport(user, input.data);
  if (!id) return Response.json({ error: messages.noPaymentAvailable }, { status: 404 });
  return Response.json({ id }, { status: 201 });
}
