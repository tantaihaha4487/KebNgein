import { apiAdminSystemBatchesRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, CollectionBatchModel, CollectionModel, UserModel } from "@/lib/db/models";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { createBatchPostHandler } from "./post-handler";

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  try {
    await requireSuperAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  await dbConnect();
  const batches = await CollectionBatchModel.find({}).sort({ createdAt: -1 }).lean();
  const batchIds = batches.map((batch) => batch._id);
  const groupIds = [...new Set(batches.flatMap((batch) => batch.groupIds.map(String)))];
  const creatorIds = [...new Set(batches.map((batch) => String(batch.createdBy)))];
  const [cohorts, collections, creators] = await Promise.all([
    groupIds.length ? CohortGroupModel.find({ _id: { $in: groupIds } }).lean() : [],
    batchIds.length ? CollectionModel.find({ batchId: { $in: batchIds } }).select("_id batchId groupId").lean() : [],
    creatorIds.length ? UserModel.find({ _id: { $in: creatorIds } }).select("_id name email").lean() : [],
  ]);
  const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
  const collectionByBatchAndGroup = new Map(
    collections.map((collection) => [`${collection.batchId}:${collection.groupId}`, String(collection._id)])
  );
  const creatorById = new Map(creators.map((creator) => [String(creator._id), creator]));

  return NextResponse.json({
    batches: batches.map((batch) => {
      const creator = creatorById.get(String(batch.createdBy));
      return {
        batchId: String(batch._id),
        title: batch.title,
        reason: batch.reason,
        amountPerMemberSatang: batch.amountPerMemberSatang,
        dueDate: batch.dueDate.toISOString(),
        createdAt: batch.createdAt.toISOString(),
        createdBy: creator?.name || creator?.email || messages.createdBy,
        cohorts: batch.groupIds.map((groupId) => {
          const id = String(groupId);
          const cohort = cohortById.get(id);
          return {
            groupId: id,
            cohortCode: cohort?.cohortCode ?? messages.cohortCode,
            nickname: cohort?.nickname ?? null,
            status: cohort?.status ?? "archived",
            collectionId: collectionByBatchAndGroup.get(`${batch._id}:${id}`) ?? null,
          };
        }),
      };
    }),
  });
}

export const POST = createBatchPostHandler();
