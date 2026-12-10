import { batchesCreateBatchMessages as messages } from "@/i18n/messages/th/common/batches";
import { paymentDestinationMessages as destinationMessages } from "@/i18n/messages/th/payments/payment-destination";
import { formatMessage } from "@/i18n/format-message";

import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import {
  CohortGroupModel,
  CollectionBatchModel,
  CollectionModel,
  UserModel,
  type CollectionDoc,
} from "@/lib/db/models";
import { createCollectionWithPayments, ensurePaymentsForCollection } from "@/lib/billing/create-collection";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import {
  acquireCollectionMutationLock,
  releaseCollectionMutationLock,
} from "@/lib/billing/collection-mutation-lock";
import { writeAuditLog } from "@/lib/audit/log";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";
import { computeDestinationHash, getCentralPaymentChannels } from "@/lib/payment-destination/server";
import { normalizeIssuanceDestination, summarizeSnapshot } from "@/lib/payment-destination/resolve";
import { checkDestinationConfirmation } from "@/lib/payment-destination/request";
import type {
  PaymentDestinationSnapshot,
  PaymentDestinationSource,
  PaymentDestinationSummary,
} from "@/lib/payment-destination/types";

export type BatchInput = {
  title: string;
  reason: string;
  amountPerMemberSatang: number;
  dueDate: Date;
  /** Omit to use all active cohorts. Supply the returned batchId to resume a partial attempt. */
  groupIds?: string[];
  batchId?: string;
  /** Defaults to each cohort's own channels. */
  paymentDestinationSource?: PaymentDestinationSource;
  /** From the preview; a first creation must match the live destinations. */
  destinationHash?: string | null;
  /** Client UUID for one confirmed batch, stable on retry, so a lost response resumes. */
  requestId?: string;
};

export type BatchPreview = {
  cohorts: Array<{
    groupId: string;
    cohortCode: string;
    memberCount: number;
    expectedTotalSatang: number;
    paymentDestination: PaymentDestinationSummary;
  }>;
  grandTotalSatang: number;
  /** Null while any selected cohort's destination is unusable. */
  destinationHash: string | null;
};

type InternalPreview = BatchPreview & {
  snapshots: Map<string, PaymentDestinationSnapshot | null>;
};

function normalizeFields(input: BatchInput) {
  const title = input.title.trim();
  const reason = input.reason.trim();
  if (!title) throw new CohortServiceError(messages.pleaseError);
  if (!reason) throw new CohortServiceError(messages.pleaseError2);
  if (!Number.isSafeInteger(input.amountPerMemberSatang) || input.amountPerMemberSatang < 1) {
    throw new CohortServiceError(messages.error);
  }
  if (!(input.dueDate instanceof Date) || Number.isNaN(input.dueDate.getTime())) {
    throw new CohortServiceError(messages.error2);
  }
  return { title, reason, amountPerMemberSatang: input.amountPerMemberSatang, dueDate: input.dueDate };
}

async function resolveCohorts(groupIds?: string[]) {
  await dbConnect();
  if (groupIds === undefined) {
    const active = await CohortGroupModel.find({ status: "active" }).sort({ cohortCode: 1 }).lean();
    if (active.length === 0) throw new CohortServiceError(messages.emptyError, 409);
    return active;
  }
  if (groupIds.length === 0) throw new CohortServiceError(messages.selectError);
  if (new Set(groupIds).size !== groupIds.length) throw new CohortServiceError(messages.selectError2);
  if (groupIds.some((id) => !Types.ObjectId.isValid(id))) throw new CohortServiceError(messages.error3);

  const cohorts = await CohortGroupModel.find({ _id: { $in: groupIds.map((id) => new Types.ObjectId(id)) } })
    .sort({ cohortCode: 1 })
    .lean();
  if (cohorts.length !== groupIds.length) throw new CohortServiceError(messages.notFoundError, 404);
  if (cohorts.some((cohort) => cohort.status !== "active")) {
    throw new CohortServiceError(messages.selectError3, 409);
  }
  return cohorts;
}

async function makePreview(input: BatchInput, groupIds?: string[]): Promise<InternalPreview> {
  const fields = normalizeFields(input);
  const source = input.paymentDestinationSource ?? "cohort";
  const cohorts = await resolveCohorts(groupIds);
  const centralDestination = source === "system_default"
    ? normalizeIssuanceDestination(await getCentralPaymentChannels(), source)
    : null;
  const snapshots = new Map<string, PaymentDestinationSnapshot | null>();
  const rows = await Promise.all(cohorts.map(async (cohort) => {
    const groupId = String(cohort._id);
    const members = await getEligibleMembers(groupId);
    const destination = centralDestination ?? normalizeIssuanceDestination(cohort.settings, source);
    snapshots.set(groupId, destination.snapshot);
    return {
      groupId,
      cohortCode: cohort.cohortCode,
      memberCount: members.length,
      expectedTotalSatang: members.length * fields.amountPerMemberSatang,
      paymentDestination: destination.summary,
    };
  }));
  if (rows.some((row) => !Number.isSafeInteger(row.expectedTotalSatang))) {
    throw new CohortServiceError(messages.error4);
  }
  const grandTotalSatang = rows.reduce((sum, row) => sum + row.expectedTotalSatang, 0);
  if (!Number.isSafeInteger(grandTotalSatang)) throw new CohortServiceError(messages.error5);
  const ready = [...snapshots.values()].every((snapshot) => snapshot !== null);
  const destinationHash = ready
    ? computeDestinationHash([...snapshots].map(([groupId, snapshot]) => ({ groupId, snapshot: snapshot! })))
    : null;
  return { cohorts: rows, grandTotalSatang, destinationHash, snapshots };
}

/** Server-only: also returns the unmasked snapshots behind the preview, for rendering its emails. */
export async function previewBatchWithDestinations(input: BatchInput): Promise<InternalPreview> {
  return makePreview(input, input.groupIds);
}

export async function previewBatch(input: BatchInput): Promise<BatchPreview> {
  const preview = await makePreview(input, input.groupIds);
  return {
    cohorts: preview.cohorts,
    grandTotalSatang: preview.grandTotalSatang,
    destinationHash: preview.destinationHash,
  };
}

function stableAuditId(value: string): Types.ObjectId {
  return new Types.ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));
}

async function persistedActor(userId: unknown, fallback: ServiceActor): Promise<ServiceActor> {
  const id = userId ? String(userId) : fallback.id;
  const user = await UserModel.findById(id, { email: 1 }).lean();
  return { id, email: user?.email ?? fallback.email };
}

function idsMatch(left: Types.ObjectId[], right: string[]): boolean {
  const a = left.map(String).sort();
  const b = right.map(String).sort();
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export type CreateBatchResult = {
  batchId: string;
  collectionIds: string[];
  createdCollectionIds: string[];
  skippedCollectionIds: string[];
  /** Collections whose payments are not all initialized yet; retry with the batchId or requestId. */
  pendingCollectionIds: string[];
  paymentDestinationSource: PaymentDestinationSource | null;
};

export class BatchCreationError extends CohortServiceError {
  constructor(public readonly batchId: string, public readonly operationError: unknown) {
    super(formatMessage(messages.create, { batchId: `${batchId}` }), 409);
    this.name = "BatchCreationError";
  }
}

type StoredBatch = NonNullable<Awaited<ReturnType<typeof loadBatch>>>;

function loadBatch(filter: { _id: string } | { requestId: string }) {
  return CollectionBatchModel.findOne(filter).lean();
}

/** A resume must describe the same batch; it never re-reads live destinations. */
function assertResumeMatches(batch: StoredBatch, fields: ReturnType<typeof normalizeFields>, input: BatchInput) {
  const storedSource = batch.paymentDestinationSource ?? null;
  if (
    batch.title !== fields.title || batch.reason !== fields.reason ||
    batch.amountPerMemberSatang !== fields.amountPerMemberSatang ||
    batch.dueDate.getTime() !== fields.dueDate.getTime() ||
    (input.groupIds !== undefined && !idsMatch(batch.groupIds as Types.ObjectId[], input.groupIds)) ||
    (input.requestId !== undefined && batch.requestId != null && batch.requestId !== input.requestId) ||
    // A batch created before destinations were frozen behaves as a cohort-sourced one.
    (input.paymentDestinationSource !== undefined && input.paymentDestinationSource !== (storedSource ?? "cohort")) ||
    (input.destinationHash != null && batch.destinationHash != null && batch.destinationHash !== input.destinationHash)
  ) {
    throw new CohortServiceError(messages.error6, 409);
  }
}

async function createFrozenBatch(
  input: BatchInput,
  fields: ReturnType<typeof normalizeFields>,
  actor: ServiceActor,
  requestId: string,
): Promise<StoredBatch> {
  const preview = await makePreview(input, input.groupIds);
  if (preview.cohorts.some((cohort) => cohort.memberCount === 0)) {
    throw new CohortServiceError(messages.error7, 409);
  }
  const confirmation = checkDestinationConfirmation(preview.destinationHash, input.destinationHash ?? null);
  if (!confirmation.ok) throw new CohortServiceError(confirmation.error, 409, confirmation.code);

  const groupIds = preview.cohorts.map((cohort) => cohort.groupId);
  await CollectionBatchModel.init();
  try {
    // One document write freezes every cohort's destination before any collection exists.
    const created = await CollectionBatchModel.create({
      ...fields,
      groupIds: groupIds.map((id) => new Types.ObjectId(id)),
      createdBy: new Types.ObjectId(actor.id),
      requestId,
      paymentDestinationSource: input.paymentDestinationSource ?? "cohort",
      destinationHash: preview.destinationHash,
      destinations: groupIds.map((groupId) => ({
        groupId: new Types.ObjectId(groupId),
        snapshot: preview.snapshots.get(groupId)!,
      })),
    });
    return created.toObject() as StoredBatch;
  } catch (error) {
    // A concurrent attempt with the same requestId won; continue its batch instead.
    if (!isDuplicateKeyError(error)) throw error;
    const existing = await loadBatch({ requestId });
    if (!existing) throw error;
    assertResumeMatches(existing, fields, input);
    return existing;
  }
}

/**
 * Fills in an existing collection's missing payments and notices under a shared payment lease.
 * Returns whether every payment is initialized. A cancelled collection has nothing left to do.
 */
async function resumeCollection(collectionId: Types.ObjectId, groupId: string): Promise<boolean> {
  const lock = await acquireCollectionMutationLock({ collectionId, groupId, mode: "payment" });
  if (!lock.ok) {
    const current = await CollectionModel.findOne({ _id: collectionId, groupId }, { status: 1 }).lean();
    return current?.status === "cancelled";
  }
  try {
    const collection = await CollectionModel.findOne({ _id: collectionId, groupId, status: { $in: ["active", "completed"] } });
    if (!collection) return true;
    const ensured = await ensurePaymentsForCollection(collection);
    if (!ensured.complete) return false;
    await syncCollectionCompletion(collection._id);
    return true;
  } finally {
    await releaseCollectionMutationLock({ collectionId, groupId, token: lock.token });
  }
}

export async function createBatch(input: BatchInput, actor: ServiceActor): Promise<CreateBatchResult> {
  await dbConnect();
  const fields = normalizeFields(input);
  let batch: StoredBatch | null;

  if (input.batchId !== undefined) {
    if (!Types.ObjectId.isValid(input.batchId)) throw new CohortServiceError(messages.notFoundError2, 404);
    batch = await loadBatch({ _id: input.batchId });
    if (!batch) throw new CohortServiceError(messages.notFoundError2, 404);
    assertResumeMatches(batch, fields, input);
  } else if (input.requestId !== undefined) {
    batch = await loadBatch({ requestId: input.requestId });
    if (batch) assertResumeMatches(batch, fields, input);
    else batch = await createFrozenBatch(input, fields, actor, input.requestId);
  } else {
    throw new CohortServiceError(destinationMessages.requestIdRequired);
  }

  const batchId = String(batch._id);
  const groupIds = (batch.groupIds as Types.ObjectId[]).map(String);
  const frozen = batch.destinations
    ? new Map(batch.destinations.map((entry) => [String(entry.groupId), entry.snapshot as PaymentDestinationSnapshot]))
    : null;
  const completed = new Set((batch.completedGroupIds ?? []).map(String));
  const collectionIds: string[] = [];
  const createdCollectionIds: string[] = [];
  const skippedCollectionIds: string[] = [];
  const pendingCollectionIds: string[] = [];
  try {
    const batchActor = await persistedActor(batch.createdBy, actor);
    await writeAuditLog({
      operationId: stableAuditId(`batch:${batchId}:created`),
      actorUserId: batchActor.id,
      actorEmail: batchActor.email,
      groupId: null,
      category: "collection",
      action: "batch_created",
      entityType: "collection_batch",
      entityId: batch._id,
      metadata: {
        groupIds,
        title: fields.title,
        amountPerMemberSatang: fields.amountPerMemberSatang,
        ...(frozen && {
          paymentDestinationSource: batch.paymentDestinationSource,
          paymentDestinations: [...frozen].map(([groupId, snapshot]) => ({
            groupId,
            channels: summarizeSnapshot(snapshot).channels,
          })),
        }),
      },
    });

    for (const groupId of groupIds) {
      const snapshot = frozen ? frozen.get(groupId) : null;
      if (frozen && !snapshot) throw new CohortServiceError(messages.createError, 409);
      let collection = await CollectionModel.findOne({ batchId: batch._id, groupId }).lean();
      let createdNow = false;
      let complete = completed.has(groupId);
      if (!collection) {
        try {
          const created = await createCollectionWithPayments({
            groupId,
            type: "urgent",
            title: fields.title,
            reason: fields.reason,
            amountPerMemberSatang: fields.amountPerMemberSatang,
            dueDate: fields.dueDate,
            createdBy: batchActor.id,
            batchId: batch._id,
            paymentDestination: snapshot ?? null,
          });
          collection = await CollectionModel.findOne({ _id: created.collectionId, groupId, batchId: batch._id }).lean();
          createdNow = Boolean(collection);
          complete = created.complete;
        } catch (err) {
          // The { batchId, groupId } unique index lost a race to a concurrent attempt:
          // that attempt owns this cohort's collection, so resume it instead of failing.
          if (!isDuplicateKeyError(err)) throw err;
          collection = await CollectionModel.findOne({ batchId: batch._id, groupId }).lean();
        }
        if (!collection) {
          throw new CohortServiceError(messages.createError, 409);
        }
      }
      if (!createdNow && !complete) {
        // A crash or lost response can leave a collection without all its payments or notices.
        complete = await resumeCollection(collection._id, groupId);
      }
      if (complete && !completed.has(groupId)) {
        await CollectionBatchModel.updateOne(
          { _id: batch._id },
          { $addToSet: { completedGroupIds: new Types.ObjectId(groupId) } },
        );
      }

      const collectionId = String(collection._id);
      collectionIds.push(collectionId);
      (createdNow ? createdCollectionIds : skippedCollectionIds).push(collectionId);
      if (!complete) pendingCollectionIds.push(collectionId);
      const collectionActor = await persistedActor(collection.createdBy, actor);
      await writeAuditLog({
        operationId: stableAuditId(`batch:${batchId}:collection:${groupId}`),
        actorUserId: collectionActor.id,
        actorEmail: collectionActor.email,
        groupId,
        category: "collection",
        action: "batch_collection_created",
        entityType: "collection",
        entityId: collection._id,
        metadata: {
          batchId,
          groupId,
          ...(snapshot && {
            paymentDestinationSource: snapshot.source,
            paymentChannels: summarizeSnapshot(snapshot).channels,
          }),
        },
      });
    }
  } catch (error) {
    if (error instanceof BatchCreationError) throw error;
    throw new BatchCreationError(batchId, error);
  }

  return {
    batchId,
    collectionIds,
    createdCollectionIds,
    skippedCollectionIds,
    pendingCollectionIds,
    paymentDestinationSource: frozen ? (batch.paymentDestinationSource ?? "cohort") : null,
  };
}

export function isBatchLocked(collection: Pick<CollectionDoc, "batchId">): boolean {
  return collection.batchId != null;
}
