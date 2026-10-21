import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute, type CohortRouteParams } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";

/** Returns the pending-slip count for the server-resolved cohort in this route. */
export async function GET(_request: Request, { params }: { params: CohortRouteParams }) {
  let groupId: string;
  try {
    ({ groupId } = await requireCohortAdminForRoute(params));
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  await dbConnect();
  const cancelledCollections = await CollectionModel.find(
    { groupId, status: "cancelled" },
    { _id: 1 },
  ).lean();
  const count = await PaymentModel.countDocuments({
    groupId,
    status: "pending_review",
    collectionId: { $nin: cancelledCollections.map((collection) => collection._id) },
  });

  return NextResponse.json({ count });
}
