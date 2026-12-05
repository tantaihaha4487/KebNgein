import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { memberReplyInput, readReportJson } from "@/lib/problem-reports/input";
import { addMemberReportReply } from "@/lib/problem-reports/member-replies";

export async function POST(request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let user;
  try {
    user = await requireActiveMember();
  } catch (error) {
    if (error instanceof AuthorizationError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }

  const input = memberReplyInput.safeParse(await readReportJson(request));
  if (!input.success) return Response.json({ error: messages.memberReplyInvalid }, { status: 400 });

  const result = await addMemberReportReply(user, (await params).reportId, input.data);
  if (result === "missing") return Response.json({ error: messages.notFound }, { status: 404 });
  if (result === "closed") return Response.json({ error: messages.memberReplyClosed }, { status: 409 });
  if (result === "reply_limit") return Response.json({ error: messages.memberReplyLimit }, { status: 422 });
  if (result === "conflict") return Response.json({ error: messages.workChanged }, { status: 409 });
  return Response.json({ ok: true }, { status: 201 });
}
