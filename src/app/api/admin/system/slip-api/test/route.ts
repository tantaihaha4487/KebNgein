import { NextResponse } from "next/server";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { dbConnect } from "@/lib/db/connect";
import { APP_SETTINGS_ID, AppSettingsModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { getEffectiveSlipApiConfig } from "@/lib/slip-verification/config";
import { testSlipApiConfiguration } from "@/lib/slip-verification/registry";
import { authorizeSystemSuperAdmin } from "../../route-helpers";

export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { admin, response } = await authorizeSystemSuperAdmin();
  if (response) return response;

  const rateLimited = await enforceRateLimit("slipApiTest", admin.id);
  if (rateLimited) return rateLimited;

  await dbConnect();
  const config = await getEffectiveSlipApiConfig();
  const result = await testSlipApiConfiguration(config);

  const now = new Date();
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    {
      $set: {
        "slipVerification.lastTestedAt": now,
        "slipVerification.lastTestOk": result.ok,
        "slipVerification.lastTestMessage": result.message.slice(0, 300),
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId: null,
    category: "settings",
    action: "slip_api_tested",
    entityType: "AppSettings",
    entityId: APP_SETTINGS_ID,
    metadata: {
      provider: config.provider,
      ok: result.ok,
    },
  });

  return NextResponse.json({
    ok: result.ok,
    message: result.message,
    testedAt: now.toISOString(),
  });
}
