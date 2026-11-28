import { authorizeSystemSuperAdmin } from "../../route-helpers";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { getReportCounts } from "@/lib/problem-reports/service";

export async function GET(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  const { response } = await authorizeSystemSuperAdmin();
  if (response) return response;
  return Response.json(await getReportCounts(), { headers: { "Cache-Control": "private, no-store" } });
}
