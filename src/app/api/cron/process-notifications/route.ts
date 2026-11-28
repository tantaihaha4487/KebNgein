import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { processNotificationQueue } from "@/lib/notifications/process-queue";

/** Requirement §6.2/§20.2: The server scheduler calls this route to process queued notification emails. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await processNotificationQueue();
  return NextResponse.json(result);
}
