import { apiAdminSystemStudentsStudentRecordIdMoveRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { moveStudentToCohort, previewMoveStudent } from "@/lib/students/move-cohort";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, CohortGroupModel, PaymentModel } from "@/lib/db/models";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { authorizeSystemSuperAdmin, systemServiceError } from "../../../route-helpers";

type Context = { params: Promise<{ studentRecordId: string }> };

export async function GET(request: Request, { params }: Context) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const { studentRecordId } = await params;
  const targetGroupId = new URL(request.url).searchParams.get("targetGroupId") ?? "";
  try {
    const preview = await previewMoveStudent(studentRecordId, targetGroupId);
    if (preview.blockers.openPayments.length === 0) return NextResponse.json(preview);
    await dbConnect();
    const payments = await PaymentModel.find({ _id: { $in: preview.blockers.openPayments.map((payment) => payment.paymentId) } })
      .select("groupId collectionId dueDate").lean();
    const collectionIds = payments.map((payment) => payment.collectionId);
    const collections = await CollectionModel.find({ _id: { $in: collectionIds } }).select("dueDate").lean();
    const dueByCollection = new Map(collections.map((collection) => [String(collection._id), collection.dueDate]));
    const groupIds = [...new Set(payments.map((payment) => String(payment.groupId)))];
    const cohorts = await CohortGroupModel.find({ _id: { $in: groupIds } }).select("_id cohortCode").lean();
    const codeById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort.cohortCode]));
    const paymentById = new Map(payments.map((payment) => [String(payment._id), payment]));
    return NextResponse.json({ ...preview, blockers: { ...preview.blockers, openPayments: preview.blockers.openPayments.map((item) => {
      const payment = paymentById.get(item.paymentId);
      const code = payment ? codeById.get(String(payment.groupId)) : undefined;
      return { ...item, href: code ? `/admin/${code}/payments/${item.paymentId}` : `/admin/system/students?payment=${item.paymentId}`, dueDate: payment ? (dueByCollection.get(String(payment.collectionId))?.toISOString() ?? new Date().toISOString()) : new Date().toISOString() };
    }) } });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}

export async function POST(request: Request, { params }: Context) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const targetGroupId = (bodyRead.value as { targetGroupId?: unknown }).targetGroupId;
  if (typeof targetGroupId !== "string") return NextResponse.json({ error: messages.pleaseError }, { status: 400 });
  const { studentRecordId } = await params;
  try {
    await moveStudentToCohort(studentRecordId, targetGroupId, { id: admin.id, email: admin.email ?? "" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}

