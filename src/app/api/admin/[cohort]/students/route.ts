import { createCohortStudentsGet } from "@/lib/admin/cohort-students-handler";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

const getStudents = createCohortStudentsGet();

export async function GET(request: Request, context: { params: Promise<{ cohort: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;
  return getStudents(request, context);
}
