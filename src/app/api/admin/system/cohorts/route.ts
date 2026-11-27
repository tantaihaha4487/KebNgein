import { apiAdminSystemCohortsRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { createCohort } from "@/lib/cohorts/manage";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { readJsonBody } from "@/lib/http/request-body";
import { authorizeSystemSuperAdmin, systemServiceError } from "../route-helpers";

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const body = bodyRead.value as { cohortCode?: unknown; nickname?: unknown };
  if (typeof body.cohortCode !== "string" || (body.nickname !== undefined && body.nickname !== null && typeof body.nickname !== "string")) {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }
  try {
    const cohort = await createCohort({ cohortCode: body.cohortCode.trim(), nickname: body.nickname as string | null | undefined }, {
      id: admin.id,
      email: admin.email ?? "",
    });
    return NextResponse.json({ ok: true, cohort: { id: String(cohort._id), cohortCode: cohort.cohortCode, nickname: cohort.nickname, status: cohort.status } }, { status: 201 });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}
