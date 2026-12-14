import { Resend, type Attachment } from "resend";
import type { EmailAttachment } from "@/lib/email/render-notification";

export type SendEmailInput = {
  idempotencyKey?: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Inline attachments (those with a content_id) are referenced from `html` as `cid:<content_id>`. */
  attachments?: EmailAttachment[];
};

export type SendEmailResult = {
  providerMessageId: string;
};

/**
 * Thin wrapper around the Resend SDK — kept as its own module so automated tests can mock
 * this exact export instead of hitting the real Resend API (AGENTS.md). RESEND_API_KEY is
 * unset in dev by design; that's fine because the queue processor only calls this when
 * AppSettings.emailSendingEnabled is true, which itself defaults to false.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not set — cannot send email while email sending is enabled.");
  }
  const emailFrom = process.env.EMAIL_FROM;
  if (!emailFrom) {
    throw new Error("EMAIL_FROM is not set — cannot send email while email sending is enabled.");
  }

  const resend = new Resend(apiKey);
  const { data, error } = await resend.emails.send({
    from: emailFrom,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    // The SDK takes camelCase and serializes to REST snake_case itself.
    // Passing content_id directly loses the CID, turning the QR into a regular attachment.
    attachments: input.attachments?.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content.toString("base64"),
      contentType: attachment.content_type,
      contentId: attachment.content_id,
    } satisfies Attachment)),
  }, input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined);

  if (error || !data) {
    throw new Error(error?.message ?? "Resend returned no data and no error");
  }

  return { providerMessageId: data.id };
}
