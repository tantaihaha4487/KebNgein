import { NextResponse } from "next/server";
import { z } from "zod";
import { writeAuditLog } from "@/lib/audit/log";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { readJsonBody } from "@/lib/http/request-body";
import { notifySecurityAdmins } from "@/lib/security/admin-alert";

const alertBodySchema = z.object({
  source: z.string().trim().min(1).max(64),
  message: z.string().trim().min(1).max(500),
  details: z.string().trim().max(2000).optional(),
});

/**
 * Internal operational alert hook called by Docker scheduler/backup scripts using CRON_SECRET.
 * Blocked from public ingress at Nginx (`location ^~ /api/cron/ { return 404; }`).
 */
export async function POST(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;

  const parsed = alertBodySchema.safeParse(bodyRead.value);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid security alert payload" }, { status: 400 });
  }

  const { source, message, details } = parsed.data;

  await writeAuditLog({
    actorUserId: null,
    actorEmail: "system",
    groupId: null,
    category: "admin",
    action: "security_alert_received",
    entityType: "System",
    metadata: { source, message },
  });

  const alertResult = await notifySecurityAdmins({
    alertKey: `cron_${source}`,
    subject: `แจ้งเตือนระบบ (${source})`,
    summary: message,
    details,
  });

  return NextResponse.json({ ok: true, alertResult });
}
