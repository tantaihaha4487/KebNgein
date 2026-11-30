import type { z } from "zod";
import { dbConnect } from "@/lib/db/connect";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { REPORT_OPEN_STATUSES, REPORT_REPLY_LIMIT } from "./contract";
import { reportId, type memberReplyInput } from "./input";

type MemberReplyResult = "updated" | "missing" | "closed" | "reply_limit" | "conflict";

export async function addMemberReportReply(
  user: { id: string },
  id: string,
  input: z.infer<typeof memberReplyInput>,
): Promise<MemberReplyResult> {
  if (!reportId.safeParse(id).success) return "missing";
  await dbConnect();

  const owner = { _id: id, userId: user.id };
  const lastReplySlot = `replies.${REPORT_REPLY_LIMIT - 1}`;
  // Couple authorization, open status, and the limit to the write itself so
  // closing the report or sending from another browser cannot race the checks.
  const updated = await ProblemReportModel.updateOne(
    { ...owner, status: { $in: REPORT_OPEN_STATUSES }, [lastReplySlot]: { $exists: false } },
    {
      $push: { replies: { actorUserId: user.id, authorRole: "member", text: input.reply, createdAt: new Date() } },
      $inc: { revision: 1 },
    },
    { runValidators: true },
  );
  if (updated.modifiedCount) return "updated";

  // The fallback is still scoped to the owner; strangers never learn the status.
  const report = await ProblemReportModel.findOne(owner, {
    status: 1,
    replies: { $slice: [REPORT_REPLY_LIMIT - 1, 1] },
  }).lean();
  if (!report) return "missing";
  if (report.status === "resolved") return "closed";
  if (report.replies.length) return "reply_limit";
  // The report may have reopened between the write and the read.
  return "conflict";
}
