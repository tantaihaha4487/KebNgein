import { apiAdminSystemAdminsGroupsRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { listGroupAdminMembers, setGroupAdmin } from "@/lib/admin-roles";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { authorizeSystemSuperAdmin, systemServiceError } from "../../route-helpers";

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const groupId = new URL(request.url).searchParams.get("groupId") ?? "";
  if (!mongoose.isValidObjectId(groupId)) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  return NextResponse.json({ members: await listGroupAdminMembers(groupId) });
}

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as { userId?: unknown; enabled?: unknown };
  if (typeof body.userId !== "string" || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }
  try {
    await setGroupAdmin(body.userId, body.enabled, { id: admin.id, email: admin.email ?? "" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}
