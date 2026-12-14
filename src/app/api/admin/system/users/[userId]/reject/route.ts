import { Types } from "mongoose";
import { enqueueStudentReview } from "@/lib/notifications/enqueue";
import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/** Requirement §10.7: admin reject with reason — user sees the reason and can retry. */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireSuperAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { userId } = await params;
  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const reason = String(formData.get("reason") ?? "").trim();

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/pending", request);
    // Named explicitly: the page's default tab depends on whether the queue is empty.
    url.searchParams.set("tab", "pending");
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!reason) return errorRedirect("reason-required");

  await dbConnect();
  // Atomic conditional transition, not check-then-write: guards against a
  // concurrent approve (or a second reject) racing on the same pending user.
  const rejectedUser = await UserModel.findOneAndUpdate(
    { _id: userId, status: "pending" },
    { $set: { status: "rejected", studentReviewId: new Types.ObjectId(), rejectionReason: reason } },
    { returnDocument: "after" }
  );
  if (!rejectedUser) {
    return errorRedirect("not-pending");
  }

  await enqueueStudentReview(rejectedUser);

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: rejectedUser.groupId,
    category: "onboarding",
    action: "user_rejected",
    entityType: "User",
    entityId: rejectedUser._id,
    metadata: { reason },
  });

  return NextResponse.redirect(publicUrl("/admin/system/pending", request), 303);
}
