import { apiAdminSystemAcademicYearRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import { previewAcademicYearChange, setAcademicYear } from "@/lib/cohorts/academic-year";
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
  const body = bodyRead.value as { action?: unknown; year?: unknown };
  if (!Number.isInteger(body.year)) return NextResponse.json({ error: messages.error }, { status: 400 });
  try {
    if (body.action === "preview") return NextResponse.json({ preview: await previewAcademicYearChange(body.year as number) });
    if (body.action === "set") {
      const updated = await setAcademicYear(body.year as number, { id: admin.id, email: admin.email ?? "" });
      return NextResponse.json({ ok: true, currentAcademicYear: updated.currentAcademicYear });
    }
    return NextResponse.json({ error: messages.error2 }, { status: 400 });
  } catch (error) {
    const handled = systemServiceError(error);
    if (handled) return handled;
    throw error;
  }
}
