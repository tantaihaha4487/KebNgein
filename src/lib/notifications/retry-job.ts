import { NotificationJobModel } from "@/lib/db/models";

/**
 * Retry only if the job is still eligible. Keeping the lease-expiry condition in
 * the update protects a concurrently reclaimed job from being reset by a stale
 * admin request.
 */
export function retryNotificationJob(jobId: string, now = new Date()) {
  return NotificationJobModel.findOneAndUpdate(
    {
      _id: jobId,
      $or: [
        { status: "failed" },
        { status: "cancelled" },
        {
          status: "processing",
          $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lte: now } }],
        },
      ],
    },
    {
      $set: {
        status: "queued",
        attempts: 0,
        lastError: null,
        leaseExpiresAt: null,
        scheduledFor: now,
      },
    },
    { returnDocument: "after" }
  );
}
