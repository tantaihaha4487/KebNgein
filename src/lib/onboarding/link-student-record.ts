import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import {
  buildPendingRetroactiveBillingIntent,
  isRetroactiveBillingEnabled,
  type PendingRetroactiveBillingIntent,
  type RetroactiveBillingSource,
} from "@/lib/billing/retroactive-member-billing";
import type { CollectionCompletionActor } from "@/lib/billing/collection-completion";

export type LinkStudentRecordOptions = {
  retroactiveBilling?: {
    source: RetroactiveBillingSource;
    actor?: CollectionCompletionActor;
    now?: () => Date;
    /** Test hook overriding the pre-claim settings lookup. */
    isRetroactiveBillingEnabled?: () => Promise<boolean>;
  };
};

export async function linkStudentRecord(
  userId: string,
  studentRecordId: string,
  options?: LinkStudentRecordOptions,
) {
  await dbConnect();
  const user = await UserModel.findById(userId, { status: 1, studentRecordId: 1, groupId: 1 }).lean();
  if (!user || user.status !== "active") return { ok: false, error: "not-active" } as const;
  if (user.studentRecordId) return { ok: false, error: "already-has-student-record" } as const;

  // Read fallible settings before claiming StudentRecord so a settings outage cannot
  // leave the record stuck as "linked" with no user pointing to it.
  const retroactiveEnabled = options?.retroactiveBilling
    ? await (options.retroactiveBilling.isRetroactiveBillingEnabled ?? isRetroactiveBillingEnabled)()
    : false;

  // Only acquire a new exclusive claim. Adopting another request's same-user
  // claim would let a losing request release a successful link's ownership.
  const claimed = await StudentRecordModel.findOneAndUpdate(
    { _id: studentRecordId, status: { $ne: "disabled" }, linkedUserId: null },
    { $set: { status: "linked", linkedUserId: user._id } },
    { returnDocument: "after" }
  ).catch((error: unknown) => {
    // The unique linkedUserId index also arbitrates different-record races.
    if (isDuplicateKeyError(error)) return null;
    throw error;
  });
  if (!claimed) return { ok: false, error: "student-record-unavailable" } as const;

  const pendingRetroactiveBilling: PendingRetroactiveBillingIntent | null =
    retroactiveEnabled && options?.retroactiveBilling
      ? buildPendingRetroactiveBillingIntent({
          groupId: claimed.groupId,
          source: options.retroactiveBilling.source,
          actor: options.retroactiveBilling.actor,
          now: options.retroactiveBilling.now,
        })
      : null;

  let linked;
  try {
    linked = await UserModel.findOneAndUpdate(
      { _id: user._id, status: "active", studentRecordId: null },
      {
        $set: {
          studentRecordId: claimed._id,
          submittedStudentId: claimed.studentId,
          groupId: claimed.groupId,
          isGroupAdmin: false,
          ...(pendingRetroactiveBilling ? { pendingRetroactiveBilling } : {}),
        },
      },
      { returnDocument: "after" }
    );
  } catch (error) {
    await StudentRecordModel.findOneAndUpdate(
      { _id: claimed._id, status: "linked", linkedUserId: user._id },
      { $set: { status: "available", linkedUserId: null } }
    ).catch(() => {});
    throw error;
  }
  if (!linked) {
    await StudentRecordModel.findOneAndUpdate(
      { _id: claimed._id, status: "linked", linkedUserId: user._id },
      { $set: { status: "available", linkedUserId: null } }
    );
    return { ok: false, error: "already-has-student-record" } as const;
  }
  return { ok: true, record: claimed, pendingRetroactiveBilling } as const;
}
