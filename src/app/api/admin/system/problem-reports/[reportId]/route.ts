import { authorizeSystemSuperAdmin } from "../../route-helpers";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { updateReportInput, readReportJson } from "@/lib/problem-reports/input";
import { updateSystemReport } from "@/lib/problem-reports/service";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";

export async function PATCH(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const input = updateReportInput.safeParse(await readReportJson(request));
  if (!input.success) return Response.json({ error: messages.invalidUpdate }, { status: 400 });
  const result = await updateSystemReport(admin, (await params).reportId, input.data);
  if (result === "missing") return Response.json({ error: messages.notFound }, { status: 404 });
  if (result === "conflict") return Response.json({ error: messages.workChanged }, { status: 409 });
  if (result === "reply_limit") return Response.json({ error: messages.replyLimit }, { status: 422 });
  if (result === "audit_pending") return Response.json({ error: messages.auditPending }, { status: 503 });
  if (result === "noop") return Response.json({ error: messages.missingChange }, { status: 400 });
  return Response.json({ ok: true });
}
