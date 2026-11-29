import { NextResponse } from "next/server";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/** Requirement §11.5: admins can archive/deactivate (and reactivate) a Student Record. */
export async function POST(request: Request, { params }: { params: Promise<{ studentRecordId: string }> }) {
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

  const { studentRecordId } = await params;

  const errorRedirect = (error: string) => {
    const url = publicUrl("/admin/system/students", request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  await dbConnect();
  const record = await StudentRecordModel.findById(studentRecordId);
  if (!record) return errorRedirect("not-found");

  const isReactivating = record.status === "disabled";
  // Restore "linked" rather than "available" if a user is still linked to this
  // record — deactivating never clears linkedUserId, so reactivating must not
  // silently make an already-linked record look unclaimed.
  record.status = isReactivating ? (record.linkedUserId ? "linked" : "available") : "disabled";
  await record.save();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: record.groupId,
    category: "student_record",
    action: isReactivating ? "reactivated" : "deactivated",
    entityType: "StudentRecord",
    entityId: record._id,
    metadata: { studentId: record.studentId },
  });

  return NextResponse.redirect(publicUrl("/admin/system/students", request), 303);
}
