import { apiAdminCohortCollectionsCollectionIdRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel } from "@/lib/db/models";
import { collectionMutationAccessStatus } from "@/lib/billing/collection-admin-access";
import { editCollection, CollectionOperationError } from "@/lib/billing/edit-cancel-collection";
import { validateCollectionEditInput } from "@/lib/billing/validate-collection-edit-input";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

export async function PUT(request: Request, { params }: { params: Promise<{ cohort: string; collectionId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }

  const { collectionId } = await params;
  if (!mongoose.isValidObjectId(collectionId)) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  await dbConnect();
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }).lean();
  if (!collection) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  if (collectionMutationAccessStatus(collection, Boolean(admin.isSuperAdmin)) === 403) {
    return NextResponse.json({ error: messages.error }, { status: 403 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const parsed = validateCollectionEditInput(bodyRead.value);
  if (!parsed.valid) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const previewHash = typeof (bodyRead.value as Record<string, unknown>).previewHash === "string"
    ? (bodyRead.value as Record<string, string>).previewHash
    : "";
  if (!/^[a-f0-9]{64}$/i.test(previewHash)) {
    return NextResponse.json({ error: messages.pleaseError }, { status: 400 });
  }
  if (collection.type === "urgent" && !parsed.value.reason) {
    return NextResponse.json({ error: messages.error2 }, { status: 400 });
  }

  try {
    const result = await editCollection({
      collectionId,
      groupId,
      actor: { userId: admin.id, email: admin.email ?? "" },
      previewHash,
      ...parsed.value,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof CollectionOperationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
