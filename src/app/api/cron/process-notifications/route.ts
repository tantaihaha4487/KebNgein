import { NextResponse } from "next/server";
import { processNotificationQueue } from "@/lib/notifications/process-queue";

/** Requirement §6.2/§20.2: Vercel Cron hits this on a schedule to process queued notification emails. */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await processNotificationQueue();
  return NextResponse.json(result);
}
