import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel } from "@/lib/db/models";
import { collectionMutationAccessStatus } from "@/lib/billing/collection-admin-access";
import { cancelCollection, CollectionOperationError } from "@/lib/billing/edit-cancel-collection";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; collectionId: string }> }) {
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
  if (!mongoose.isValidObjectId(collectionId)) return NextResponse.json({ error: "ไม่พบรายการเก็บเงิน" }, { status: 404 });
  await dbConnect();
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }).lean();
  if (!collection) return NextResponse.json({ error: "ไม่พบรายการเก็บเงิน" }, { status: 404 });
  if (collectionMutationAccessStatus(collection, Boolean(admin.isSuperAdmin)) === 403) {
    return NextResponse.json({ error: "รายการข้ามรุ่นนี้ยกเลิกได้เฉพาะ Super admin" }, { status: 403 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as Record<string, unknown>;
  if (typeof body.reason !== "string" || typeof body.previewHash !== "string") {
    return NextResponse.json({ error: "กรุณาระบุเหตุผลและยืนยันตัวอย่างการคืนยอด" }, { status: 400 });
  }
  try {
    const result = await cancelCollection({
      collectionId,
      groupId,
      actor: { userId: admin.id, email: admin.email ?? "" },
      reason: body.reason,
      previewHash: body.previewHash,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof CollectionOperationError) return NextResponse.json({ error: error.message }, { status: error.status });
    // Cancellation leaves a durable per-payment journal; retrying the same reason and
    // preview hash resumes without crediting a member twice.
    return NextResponse.json({ error: "ยกเลิกรายการยังไม่เสร็จ กรุณาส่งคำขอเดิมซ้ำเพื่อดำเนินการต่อ" }, { status: 500 });
  }
}
