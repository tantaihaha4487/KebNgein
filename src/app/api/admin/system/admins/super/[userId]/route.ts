import { NextResponse } from "next/server";
import { demoteSuperAdmin } from "@/lib/admin-roles";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { authorizeSystemSuperAdmin, systemServiceError } from "../../../route-helpers";

export async function DELETE(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const { userId } = await params;
  try {
    await demoteSuperAdmin(userId, { id: admin.id, email: admin.email ?? "" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}
