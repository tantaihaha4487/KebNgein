import { notificationsProcessQueueMessages as messages } from "@/i18n/messages/th/common/notifications";

import { getAdminEmails } from "@/lib/auth/super-admin-sync";
import { dbConnect } from "@/lib/db/connect";
import {
  BillingCycleModel,
  CollectionModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
  SlipSubmissionModel,
  UserModel,
} from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { getEditableCohortSettings, toEffectiveCohortSettings } from "@/lib/cohorts";
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
import { sendEmail } from "@/lib/email/resend-client";
import {
  renderStudentReviewEmail,
  type RenderedEmail,
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
  renderManualResendEmail,
  renderCreditAvailableEmail,
  renderPaymentRejectedEmail,
  type CollectionNoticeDestinations,
  type CollectionNoticePaymentChannels,
} from "@/lib/email/render-notification";
import { generatePromptPayQrBuffer } from "@/lib/qr/promptpay";
import type {
  AdminSlipSubmittedTemplateData,
  CollectionNoticeTemplateData,
  CreditAvailableTemplateData,
  PaymentRejectedTemplateData,
} from "@/lib/notifications/enqueue";
import { NOTIFICATION_LEASE_MS } from "@/lib/constants";
import { createDeadline, type Deadline } from "@/lib/runtime/deadline";

const MAX_JOBS_PER_RUN = 25;
const EXPIRED_LEASE_ERROR =
  messages.eXPIREDLEASEERROR;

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
  budgetExhausted: boolean;
};

type SendEmail = typeof sendEmail;

type ProcessQueueDependencies = {
  send?: SendEmail;
  deadline?: Deadline;
  now?: () => Date;
  groupId?: string;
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
export async function processNotificationQueue({
  send = sendEmail,
  deadline = createDeadline(),
  now = () => new Date(),
  groupId,
}: ProcessQueueDependencies = {}): Promise<ProcessQueueResult> {
  await dbConnect();
  const systemSettings = await getSettings();

  const result: ProcessQueueResult = {
    claimed: 0,
    sent: 0,
    failed: 0,
    cancelled: 0,
    budgetExhausted: false,
  };
  if (!systemSettings.emailSendingEnabled) return result;

  for (let i = 0; i < MAX_JOBS_PER_RUN; i++) {
    if (deadline.expired()) {
      result.budgetExhausted = true;
      break;
    }
    const claimTime = now();
    const leaseUntil = new Date(claimTime.getTime() + NOTIFICATION_LEASE_MS);
    const job = await NotificationJobModel.findOneAndUpdate(
      {
        ...(groupId ? { groupId } : {}),
        scheduledFor: { $lte: claimTime },
        $or: [
          { status: "queued" },
          {
            status: "processing",
            leaseExpiresAt: { $lte: claimTime },
          },
        ],
      },
      {
        $set: { status: "processing", leaseExpiresAt: leaseUntil },
        $inc: { attempts: 1 },
      },
      { sort: { scheduledFor: 1 }, returnDocument: "after" }
    );
    if (!job) break;
    result.claimed++;
    if (job.attempts > job.maxAttempts) {
      job.status = "failed";
      job.leaseExpiresAt = null;
      job.lastError = EXPIRED_LEASE_ERROR;
      await job.save();
      await NotificationLogModel.create({
        notificationJobId: job._id,
        attemptNumber: job.attempts,
        status: "failed",
        errorMessage: EXPIRED_LEASE_ERROR,
      });
      result.failed++;
      continue;
    }

    try {
      let email: RenderedEmail;
      if (job.type === "student_review") {
        const [current, recipient] = await Promise.all([
          getSettings(),
          UserModel.findOne(
            { _id: job.recipientUserId, studentReviewId: job._id },
            { status: 1, email: 1, rejectionReason: 1 },
          ).lean(),
        ]);
        if (!current.studentReviewEmailsEnabled || !recipient?.email ||
            recipient.status !== job.templateData?.status ||
            !(recipient.status === "active" || (recipient.status === "rejected" && recipient.rejectionReason))) {
          job.status = "cancelled";
          job.leaseExpiresAt = null;
          job.lastError = null;
          await job.save();
          result.cancelled++;
          continue;
        }
        if (!current.emailSendingEnabled) {
          job.status = "queued";
          job.leaseExpiresAt = null;
          job.attempts--;
          await job.save();
          break;
        }
        job.recipientEmail = recipient.email;
        email = renderStudentReviewEmail(current.appDisplayName,
          recipient.status === "rejected" ? recipient.rejectionReason! : null);
      } else {
        if (!job.groupId) throw new Error("Missing cohort for notification");
        const storedSettings = await getEditableCohortSettings(job.groupId);
        const settings = toEffectiveCohortSettings(storedSettings);

        const isAdminSlipNotice = job.type === "admin_slip_submitted";
        if (isAdminSlipNotice && !settings.adminSlipEmailsEnabled) {
          job.status = "cancelled";
          job.leaseExpiresAt = null;
          await job.save();
          result.cancelled++;
          continue;
        }

        let templateData = job.templateData;
        let collectionId = job.collectionId;
        const isCollectionNotice = job.type === "collection_notice" || job.type === "manual_resend";
        if (isAdminSlipNotice) {
          const queuedNotice = templateData as AdminSlipSubmittedTemplateData;
          const payment = job.paymentId ? await PaymentModel.findOne(
            { _id: job.paymentId, groupId: job.groupId, status: "pending_review" },
            { activeSlipSubmissionId: 1, collectionId: 1, pendingSlipReview: 1 },
          ).lean() : null;
          const sameReview = !queuedNotice.reviewWindowId ||
            queuedNotice.reviewWindowId === String(payment?.pendingSlipReview?.initialSlipSubmissionId);
          const [slip, collection] = sameReview && payment?.activeSlipSubmissionId
            ? await Promise.all([
              SlipSubmissionModel.findOne(
                { _id: payment.activeSlipSubmissionId, paymentId: payment._id, groupId: job.groupId },
                { submittedPaidAmountSatang: 1 },
              ).lean(),
              CollectionModel.exists({ _id: payment.collectionId, groupId: job.groupId, status: { $ne: "cancelled" } }),
            ])
            : [null, null];
          if (!slip || !collection) {
            job.status = "cancelled";
            job.leaseExpiresAt = null;
            job.lastError = messages.slipNoLongerPending;
            await job.save();
            result.cancelled++;
            continue;
          }
          templateData = { ...queuedNotice, submittedPaidAmountSatang: slip.submittedPaidAmountSatang };
        }
        if (isCollectionNotice && job.paymentId) {
          const payment = await PaymentModel.findOne(
            { _id: job.paymentId, groupId: job.groupId },
            { status: 1, netAmountDueSatang: 1, balanceAppliedSatang: 1, balanceInitializationPending: 1, groupId: 1, collectionId: 1 }
          ).lean();
          if (payment?.balanceInitializationPending) {
            job.status = "queued";
            job.leaseExpiresAt = null;
            job.attempts = Math.max(0, job.attempts - 1);
            job.scheduledFor = new Date(claimTime.getTime() + 30_000);
            await job.save();
            continue;
          }
          if (
            job.type === "collection_notice" &&
            payment?.groupId && String(payment.groupId) === String(job.groupId) &&
            (payment.status === "paid" || payment.status === "paid_by_credit" || payment.netAmountDueSatang <= 0)
          ) {
            job.status = "cancelled";
            job.leaseExpiresAt = null;
            await job.save();
            result.cancelled++;
            continue;
          }
          if (payment) {
            collectionId = payment.collectionId;
            templateData = {
              ...(job.templateData as CollectionNoticeTemplateData),
              balanceAppliedSatang: payment.balanceAppliedSatang,
              netAmountDueSatang: payment.netAmountDueSatang,
            };
          }
        }

        const collection = isCollectionNotice && collectionId
          ? await CollectionModel.findOne(
            { _id: collectionId, groupId: job.groupId }, { paymentDestination: 1, type: 1, billingCycleId: 1 },
          ).lean()
          : null;
        if (collection?.type === "recurring" && collection.billingCycleId &&
          (settings.emailTemplateSubject?.includes("{cycleName}") || settings.emailTemplateBody?.includes("{cycleName}"))
        ) {
          const cycle = await BillingCycleModel.findOne(
            { _id: collection.billingCycleId, groupId: job.groupId }, { name: 1 },
          ).lean();
          templateData = { ...(templateData as CollectionNoticeTemplateData), cycleName: cycle?.name ?? "" };
        }

        const noticeSettings = resolveCollectionPaymentDestination(collection ?? {}, settings);
        const hasSnapshot = Boolean(collection?.paymentDestination);
        const knownDestinations = [storedSettings, ...(hasSnapshot && systemSettings.paymentChannels ? [systemSettings.paymentChannels] : [])];
        email = await renderJobEmail(
          job.type,
          templateData,
          { ...noticeSettings, appDisplayName: systemSettings.appDisplayName },
          knownDestinations,
          hasSnapshot,
        );
        if (job.recipientUserId || isAdminSlipNotice) {
          const recipient = job.recipientUserId ? await UserModel.findById(job.recipientUserId, {
            email: 1,
            status: 1,
            isSuperAdmin: 1,
            superAdminSource: 1,
            isGroupAdmin: 1,
            groupId: 1,
          }).lean() : null;
          const currentEmail = recipient?.email?.trim();
          // Environment grants may still be stored when the former admin has
          // never signed in since their address was removed from ADMIN_EMAILS.
          const isCurrentSuperAdmin = recipient?.isSuperAdmin && (
            recipient.superAdminSource !== "env" || Boolean(currentEmail && getAdminEmails().has(currentEmail.toLowerCase()))
          );
          const canReviewSlip = recipient?.status === "active" &&
            (isCurrentSuperAdmin || (recipient.isGroupAdmin && String(recipient.groupId) === String(job.groupId)));
          if (!currentEmail || (isAdminSlipNotice && !canReviewSlip)) {
            job.status = "cancelled";
            job.leaseExpiresAt = null;
            job.lastError = isAdminSlipNotice ? messages.slipRecipientUnauthorized : "Recipient account is unavailable";
            await job.save();
            result.cancelled++;
            continue;
          }
          job.recipientEmail = currentEmail;
        }
      }

      const sent = await send({
        ...(job.type === "student_review" ? { idempotencyKey: `student-review/${job._id}` } : {}),
        to: job.recipientEmail,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: email.attachments,
      });
      job.status = "sent";
      job.providerMessageId = sent.providerMessageId;
      job.lastError = null;
      job.leaseExpiresAt = null;
      await job.save();
      try {
        await NotificationLogModel.create({
          notificationJobId: job._id,
          attemptNumber: job.attempts,
          status: "sent",
          providerMessageId: sent.providerMessageId,
        });
      } catch (error) {
        if (job.type !== "student_review") throw error;
        // The sent result is already durable. Never resend a decision to repair its log.
        console.error("Could not log sent student review", job._id);
      }
      result.sent++;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      job.lastError = errorMessage;
      job.status = nextJobStatusAfterFailure(job.attempts, job.maxAttempts);
      job.leaseExpiresAt = null;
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
  settings: CollectionNoticePaymentChannels & {
    appDisplayName: string;
    emailTemplateSubject: string;
    emailTemplateBody: string;
  },
  knownDestinations: readonly CollectionNoticeDestinations[],
  useConfirmedDestination: boolean,
) {
  switch (type) {
    case "collection_notice":
    case "manual_resend": {
      const data = templateData as CollectionNoticeTemplateData;
      const qrPng = settings.promptPayId
        ? await generatePromptPayQrBuffer(settings.promptPayId, data.netAmountDueSatang)
        : null;
      const render = type === "manual_resend" ? renderManualResendEmail : renderCollectionNoticeEmail;
      return render(
        { subject: settings.emailTemplateSubject, body: settings.emailTemplateBody },
        data,
        settings,
        qrPng,
        knownDestinations,
        useConfirmedDestination,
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
