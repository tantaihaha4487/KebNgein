import { dbConnect } from "@/lib/db/connect";
import { NotificationJobModel, NotificationLogModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { sendEmail } from "@/lib/email/resend-client";
import {
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
  renderCreditAvailableEmail,
  renderPaymentRejectedEmail,
} from "@/lib/email/render-notification";
import { generatePromptPayQrBuffer } from "@/lib/qr/promptpay";
import type {
  AdminSlipSubmittedTemplateData,
  CollectionNoticeTemplateData,
  CreditAvailableTemplateData,
  PaymentRejectedTemplateData,
} from "@/lib/notifications/enqueue";

const BATCH_SIZE = 20;

/**
 * Requirement §20.4: after a failed send, decide whether the job goes back to "queued" for
 * another automatic attempt or becomes terminally "failed" once NOTIFICATION_MAX_ATTEMPTS is
 * reached. `attempts` is the count AFTER the just-failed attempt (already incremented by the
 * claim step), so `attempts >= maxAttempts` means this failure just used up the last try.
 */
export function nextJobStatusAfterFailure(attempts: number, maxAttempts: number): "queued" | "failed" {
  return attempts >= maxAttempts ? "failed" : "queued";
}

export type ProcessQueueResult = {
  claimed: number;
  sent: number;
  failed: number;
  cancelled: number;
};

/**
 * Requirement §20.2/§20.4: claim-then-process one queued job at a time via an atomic
 * findOneAndUpdate (no multi-document transactions available — this is what actually
 * prevents two concurrent cron invocations from double-sending the same job). Failed sends
 * go back to "queued" for another automatic attempt until NOTIFICATION_MAX_ATTEMPTS is hit,
 * then become terminally "failed" for manual admin retry.
 *
 * If AppSettings.emailSendingEnabled is off, nothing is claimed at all — jobs stay queued
 * until an admin turns sending on (this is also why RESEND_API_KEY being unset in dev is
 * safe: emailSendingEnabled defaults to false, so sendEmail() is never reached).
 */
export async function processNotificationQueue(): Promise<ProcessQueueResult> {
  await dbConnect();
  const settings = await getSettings();

  const result: ProcessQueueResult = { claimed: 0, sent: 0, failed: 0, cancelled: 0 };
  if (!settings.emailSendingEnabled) return result;

  for (let i = 0; i < BATCH_SIZE; i++) {
    const job = await NotificationJobModel.findOneAndUpdate(
      { status: "queued", scheduledFor: { $lte: new Date() } },
      { $set: { status: "processing" }, $inc: { attempts: 1 } },
      { sort: { scheduledFor: 1 }, returnDocument: "after" }
    );
    if (!job) break;
    result.claimed++;

    if (job.type === "admin_slip_submitted" && !settings.adminSlipEmailsEnabled) {
      job.status = "cancelled";
      await job.save();
      result.cancelled++;
      continue;
    }

    try {
      const email = await renderJobEmail(job.type, job.templateData, settings);
      const sent = await sendEmail({
        to: job.recipientEmail,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: email.attachments,
      });
      job.status = "sent";
      job.providerMessageId = sent.providerMessageId;
      job.lastError = null;
      await job.save();
      await NotificationLogModel.create({
        notificationJobId: job._id,
        attemptNumber: job.attempts,
        status: "sent",
        providerMessageId: sent.providerMessageId,
      });
      result.sent++;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      job.lastError = errorMessage;
      job.status = nextJobStatusAfterFailure(job.attempts, job.maxAttempts);
      await job.save();
      await NotificationLogModel.create({
        notificationJobId: job._id,
        attemptNumber: job.attempts,
        status: "failed",
        errorMessage,
      });
      if (job.status === "failed") result.failed++;
    }
  }

  return result;
}

async function renderJobEmail(
  type: string,
  templateData: unknown,
  settings: { promptPayId: string; appDisplayName: string; emailTemplateSubject: string; emailTemplateBody: string }
) {
  switch (type) {
    case "collection_notice": {
      const data = templateData as CollectionNoticeTemplateData;
      const qrPng = settings.promptPayId
        ? await generatePromptPayQrBuffer(settings.promptPayId, data.netAmountDueSatang)
        : null;
      return renderCollectionNoticeEmail(
        { subject: settings.emailTemplateSubject, body: settings.emailTemplateBody },
        data,
        settings,
        qrPng
      );
    }
    case "payment_rejected":
      return renderPaymentRejectedEmail(templateData as PaymentRejectedTemplateData);
    case "credit_available":
      return renderCreditAvailableEmail(templateData as CreditAvailableTemplateData);
    case "admin_slip_submitted":
      return renderAdminSlipSubmittedEmail(templateData as AdminSlipSubmittedTemplateData);
    default:
      throw new Error(`processNotificationQueue: no email renderer for job type "${type}"`);
  }
}
