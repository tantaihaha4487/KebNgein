import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { reportId } from "@/lib/problem-reports/input";
import { X_ROBOTS_TAG_VALUE } from "@/lib/security/bot-guard";

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ reportId: string }> }) {
  let user;
  try {
    user = await requireActiveMember();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return Response.json({ error: error.message }, { status: error.status, headers: privateHeaders });
    }
    throw error;
  }

  const { reportId: id } = await params;
  const missing = () => Response.json({ error: messages.notFound }, { status: 404, headers: privateHeaders });
  if (!reportId.safeParse(id).success) return missing();

  await dbConnect();
  // Cohort admins receive no special access. Reports remain with their
  // owner after a cohort move, like the corresponding detail page.
  const report = await ProblemReportModel.findOne({
    _id: id,
    hasScreenshot: true,
    ...(user.isSuperAdmin ? {} : { userId: user.id }),
  }).select("+screenshotBytes");
  if (!report?.screenshotBytes?.length) return missing();

  return new Response(Uint8Array.from(report.screenshotBytes), {
    headers: {
      ...privateHeaders,
      "Content-Type": "image/webp",
      "Content-Disposition": 'inline; filename="screenshot.webp"',
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": X_ROBOTS_TAG_VALUE,
    },
  });
}

