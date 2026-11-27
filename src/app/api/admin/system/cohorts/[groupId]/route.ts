import { apiAdminSystemCohortsGroupIdRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { archiveCohort, previewArchiveCohort, renameCohort, unarchiveCohort } from "@/lib/cohorts/manage";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { authorizeSystemSuperAdmin, systemServiceError } from "../../route-helpers";

type Context = { params: Promise<{ groupId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as { nickname?: unknown };
  if (body.nickname !== null && typeof body.nickname !== "string") {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }
  const { groupId } = await params;
  try {
    const cohort = await renameCohort(groupId, body.nickname as string | null, { id: admin.id, email: admin.email ?? "" });
    return NextResponse.json({ ok: true, nickname: cohort.nickname });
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
  const action = (bodyRead.value as { action?: unknown }).action;
  const { groupId } = await params;
  try {
    if (action === "preview_archive") return NextResponse.json(await previewArchiveCohort(groupId));
    if (action === "archive") {
      await archiveCohort(groupId, { id: admin.id, email: admin.email ?? "" });
      return NextResponse.json({ ok: true });
    }
    if (action === "unarchive") {
      await unarchiveCohort(groupId, { id: admin.id, email: admin.email ?? "" });
      return NextResponse.json({ ok: true, note: messages.note });
    }
    return NextResponse.json({ error: messages.error2 }, { status: 400 });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}
