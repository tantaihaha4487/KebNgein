import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { COLLECTION_TYPES, COLLECTION_STATUSES } from "@/lib/constants";
import { paymentDestinationSnapshotSchema } from "@/lib/db/models/payment-destination.schema";

const memberSnapshotSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    studentRecordId: { type: Schema.Types.ObjectId, ref: "StudentRecord", required: true },
    studentId: { type: String, required: true },
    name: { type: String, required: true },
    retroactive: { type: Boolean, default: false },
  },
  { _id: false }
);

const collectionFieldsSnapshotSchema = new Schema({
  title: { type: String, required: true },
  reason: { type: String, default: null },
  amountPerMemberSatang: { type: Number, required: true },
  dueDate: { type: Date, required: true },
}, { _id: false });

const collectionEditJournalSchema = new Schema({
  operationId: { type: Schema.Types.ObjectId, required: true },
  actorUserId: { type: Schema.Types.ObjectId, default: null },
  actorEmail: { type: String, default: "" },
  previewHash: { type: String, required: true },
  before: { type: collectionFieldsSnapshotSchema, required: true },
  after: { type: collectionFieldsSnapshotSchema, required: true },
  affectedPaymentCount: { type: Number, required: true },
  affectedPaymentIds: { type: [Schema.Types.ObjectId], default: [] },
}, { _id: false });

const collectionCancellationJournalSchema = new Schema({
  operationId: { type: Schema.Types.ObjectId, required: true },
  actorUserId: { type: Schema.Types.ObjectId, default: null },
  actorEmail: { type: String, default: "" },
  reason: { type: String, required: true },
  previewHash: { type: String, required: true },
  statusCounts: {
    unpaid: { type: Number, default: 0 },
    rejected: { type: Number, default: 0 },
    pending_review: { type: Number, default: 0 },
    paid_by_credit: { type: Number, default: 0 },
    paid: { type: Number, default: 0 },
  },
  reversalEligiblePaymentCount: { type: Number, required: true },
  cashPaidPaymentCount: { type: Number, required: true },
  creditReturnedSatang: { type: Number, required: true },
  debtRestoredSatang: { type: Number, required: true },
}, { _id: false });

const collectionMutationLockSchema = new Schema({
  token: { type: Schema.Types.ObjectId, required: true },
  leaseExpiresAt: { type: Date, required: true },
}, { _id: false });

const collectionSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    type: { type: String, enum: COLLECTION_TYPES, required: true },
    batchId: { type: Schema.Types.ObjectId, ref: "CollectionBatch", default: null, index: true },
    billingCycleId: { type: Schema.Types.ObjectId, ref: "BillingCycle", default: null },
    cycleRunKey: { type: String },
    title: { type: String, required: true },
    reason: { type: String, default: null },
    amountPerMemberSatang: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: COLLECTION_STATUSES, default: "active" },
    // Frozen at issue time for urgent and batch collections. Null keeps the cohort's live
    // settings, which historic and recurring collections still use.
    paymentDestination: { type: paymentDestinationSnapshotSchema, default: null },
    mutationLock: { type: collectionMutationLockSchema, default: null },
    // Shared leases held by in-flight payment actions (slip, approve, credit…). They don't
    // exclude each other, only an edit/cancel `mutationLock`.
    paymentLeases: { type: [collectionMutationLockSchema], default: [] },
    pendingEdit: { type: collectionEditJournalSchema, default: null },
    pendingEditAudit: { type: collectionEditJournalSchema, default: null },
    pendingCancellation: { type: collectionCancellationJournalSchema, default: null },
    cancellation: { type: collectionCancellationJournalSchema, default: null },
    pendingCompletionAudit: {
      type: new Schema({
        operationId: { type: Schema.Types.ObjectId, required: true },
        action: { type: String, enum: ["completed", "reopened"], required: true },
        actorUserId: { type: Schema.Types.ObjectId, default: null },
        actorEmail: { type: String, default: "" },
        totalPayments: { type: Number, required: true },
        outstandingPayments: { type: Number, required: true },
      }, { _id: false }),
      default: null,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    memberSnapshot: { type: [memberSnapshotSchema], default: [] },
    notificationSummary: {
      queued: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

collectionSchema.index({ groupId: 1, status: 1, dueDate: 1 });
// A partial (not sparse) unique index: sparse only excludes documents where
// the field is entirely absent, but non-recurring collections still get an
// explicit cycleRunKey of undefined/null written by Mongoose in some code
// paths — the $type filter excludes those robustly regardless of how the
// field ends up set, unlike sparse.
collectionSchema.index(
  { groupId: 1, cycleRunKey: 1 },
  { unique: true, partialFilterExpression: { cycleRunKey: { $type: "string" } } }
);
// One collection per cohort per cross-cohort batch, so a retried or concurrent
// createBatch() cannot fan out twice into the same cohort.
collectionSchema.index(
  { batchId: 1, groupId: 1 },
  { unique: true, partialFilterExpression: { batchId: { $type: "objectId" } } }
);

export type CollectionDoc = InferSchemaType<typeof collectionSchema>;

export const CollectionModel: Model<CollectionDoc> =
  (models.Collection as Model<CollectionDoc>) ||
  model<CollectionDoc>("Collection", collectionSchema);
