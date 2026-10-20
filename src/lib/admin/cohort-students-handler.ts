import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel } from "@/lib/db/models";

type CohortParams = Promise<{ cohort: string }>;
type CohortGuard = (params: CohortParams) => Promise<{ groupId: string }>;

/** Read-only cohort roster handler; the injectable guard keeps its HTTP denial path testable. */
export function createCohortStudentsGet(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function GET(_request: Request, { params }: { params: CohortParams }) {
    let groupId: string;
    try {
      ({ groupId } = await guard(params));
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }

    await dbConnect();
    const students = await StudentRecordModel.find(
      { groupId },
      { studentId: 1, fullName: 1, nickname: 1, rosterEmail: 1, status: 1, linkedUserId: 1 }
    ).sort({ studentId: 1 }).lean();

    return NextResponse.json({ students });
  };
}
