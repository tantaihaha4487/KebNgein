import { NextResponse } from "next/server";
import { AuthorizationError, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { PDPA_CONSENT_VERSION } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { publicUrl } from "@/lib/http/public-url";

/** Requirement §10.1-§10.2: PDPA consent must be recorded before student ID entry. */
export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let sessionUser;
  try {
    sessionUser = await requireUser();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const rateLimited = await enforceRateLimit("memberMutation", sessionUser.id);
  if (rateLimited) return rateLimited;

  await dbConnect();
  // Idempotent: only sets consent fields the first time, safe to resubmit
  // (double form submit, back-button navigation).
  await UserModel.updateOne(
    { _id: sessionUser.id, pdpaConsentAt: null },
    { $set: { pdpaConsentAt: new Date(), pdpaConsentVersion: PDPA_CONSENT_VERSION } }
  );

  return NextResponse.redirect(publicUrl("/onboarding/student-id", request), 303);
}
