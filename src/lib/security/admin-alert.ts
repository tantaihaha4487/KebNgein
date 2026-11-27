import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { sendEmail } from "@/lib/email/resend-client";
import { enforceRateLimit } from "@/lib/http/rate-limit";

export type SecurityAlertInput = {
  alertKey: string;
  subject: string;
  summary: string;
  details?: string;
};

export type SecurityAlertResult =
  | { sent: true; recipientCount: number }
  | { sent: false; reason: "rate_limited" | "email_not_configured" | "no_recipients" };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function resolveSuperAdminEmails(): Promise<string[]> {
  const recipients = new Set<string>(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );

  await dbConnect();
  const dbAdmins = await UserModel.find(
    { isSuperAdmin: true, status: "active" },
    { email: 1 }
  ).lean();
  for (const admin of dbAdmins) {
    if (typeof admin.email === "string" && admin.email.trim()) {
      recipients.add(admin.email.trim().toLowerCase());
    }
  }

  return [...recipients];
}

/**
 * Sends a rate-limited operational security alert email to active Super Admins via Resend.
 * Gracefully no-ops when Resend is unconfigured (e.g. local dev without RESEND_API_KEY).
 */
export async function notifySecurityAdmins(
  input: SecurityAlertInput
): Promise<SecurityAlertResult> {
  if (!process.env.RESEND_API_KEY?.trim() || !process.env.EMAIL_FROM?.trim()) {
    return { sent: false, reason: "email_not_configured" };
  }

  const rateLimited = await enforceRateLimit("securityAlert", input.alertKey);
  if (rateLimited) {
    return { sent: false, reason: "rate_limited" };
  }

  const recipients = await resolveSuperAdminEmails();
  if (recipients.length === 0) {
    return { sent: false, reason: "no_recipients" };
  }

  const text = input.details ? `${input.summary}\n\n${input.details}` : input.summary;
  const html = `
    <div style="font-family: sans-serif; line-height: 1.5; color: #111827;">
      <h2 style="margin: 0 0 12px;">[KebNgein Security Alert] ${escapeHtml(input.subject)}</h2>
      <p style="margin: 0 0 12px;">${escapeHtml(input.summary)}</p>
      ${
        input.details
          ? `<pre style="background: #f3f4f6; padding: 12px; border-radius: 6px; white-space: pre-wrap;">${escapeHtml(input.details)}</pre>`
          : ""
      }
    </div>
  `;

  await Promise.allSettled(
    recipients.map((to) =>
      sendEmail({
        to,
        subject: `[KebNgein Security Alert] ${input.subject}`,
        html,
        text,
      })
    )
  );

  return { sent: true, recipientCount: recipients.length };
}
