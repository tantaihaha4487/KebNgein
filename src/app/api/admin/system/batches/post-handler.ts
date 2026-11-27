import { apiAdminSystemBatchesPostHandlerMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { BatchCreationError, createBatch } from "@/lib/batches/create-batch";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, CollectionModel } from "@/lib/db/models";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { parseBatchInput } from "./batch-input";

type BatchPostDependencies = {
  authorize: typeof requireSuperAdmin;
  create: typeof createBatch;
};

/** Dependency entry point keeps the create route's Super-admin boundary unit-testable. */
export function createBatchPostHandler(overrides: Partial<BatchPostDependencies> = {}) {
  const authorize = overrides.authorize ?? requireSuperAdmin;
  const create = overrides.create ?? createBatch;

  return async function POST(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    try {
      admin = await authorize();
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }

    const bodyRead = await readJsonBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const parsed = parseBatchInput(bodyRead.value);
    if (!parsed.valid) return NextResponse.json({ error: parsed.error }, { status: 400 });

    let result;
    try {
      result = await create(parsed.value, { id: admin.id, email: admin.email ?? "" });
    } catch (error) {
      if (error instanceof BatchCreationError) {
        return NextResponse.json({ error: error.message, batchId: error.batchId }, { status: error.status });
      }
      if (error instanceof CohortServiceError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }

    await dbConnect();
    const collections = await CollectionModel.find({ _id: { $in: result.collectionIds } })
      .select("_id groupId amountPerMemberSatang memberSnapshot")
      .lean();
    const groupIds = [...new Set(collections.map((collection) => String(collection.groupId)))];
    const cohorts = groupIds.length
      ? await CohortGroupModel.find({ _id: { $in: groupIds } }).lean()
      : [];
    const collectionById = new Map(collections.map((collection) => [String(collection._id), collection]));
    const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
    const createdCollectionIds = new Set(result.createdCollectionIds);
    const rows = result.collectionIds.flatMap((collectionId) => {
      const collection = collectionById.get(collectionId);
      if (!collection) return [];
      const groupId = String(collection.groupId);
      const cohort = cohortById.get(groupId);
      return [{
        groupId,
        cohortCode: cohort?.cohortCode ?? messages.cohortCode,
        collectionId,
        memberCount: collection.memberSnapshot.length,
        expectedTotalSatang: collection.memberSnapshot.length * collection.amountPerMemberSatang,
        createdNow: createdCollectionIds.has(collectionId),
      }];
    });

    return NextResponse.json({
      ok: true,
      batchId: result.batchId,
      cohorts: rows,
      grandTotalSatang: rows.reduce((sum, row) => sum + row.expectedTotalSatang, 0),
    });
  };
}
