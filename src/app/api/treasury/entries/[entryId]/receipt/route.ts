import mongoose from "mongoose";
import type { Session } from "next-auth";
import { NextResponse } from "next/server";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { TreasuryEntryModel } from "@/lib/db/models";
import { downloadReceiptFile } from "@/lib/storage/gridfs";
import { canAccessReceiptForCohort } from "@/lib/auth/cohort-access";
import { enforceRateLimit } from "@/lib/http/rate-limit";

const RECEIPT_NOT_FOUND = "ไม่พบไฟล์ใบเสร็จ";

function notFound() {
  return NextResponse.json({ error: RECEIPT_NOT_FOUND }, { status: 404 });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ entryId: string }> }
) {
  let user: Session["user"];
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const rateLimited = await enforceRateLimit("fileDownload", user.id);
  if (rateLimited) return rateLimited;

  const { entryId } = await params;
  if (!mongoose.isValidObjectId(entryId)) return notFound();

  try {
    await dbConnect();
    const entry = await TreasuryEntryModel.findOne({
      _id: entryId,
      ...(user.isSuperAdmin ? {} : { groupId: user.groupId }),
    }, {
      receiptFileId: 1,
      receiptMimeType: 1,
      groupId: 1,
    }).lean();
    if (!entry?.receiptFileId) return notFound();
    if (!canAccessReceiptForCohort(user, String(entry.groupId))) return notFound();

    const file = await downloadReceiptFile(entry.receiptFileId);
    if (!file) return notFound();

    return new NextResponse(new Uint8Array(file.buffer), {
      headers: {
        "Content-Type": entry.receiptMimeType ?? file.contentType,
        "Content-Disposition": "inline",
        "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Cache-Control": "private, max-age=0, no-store",
      },
    });
  } catch {
    return notFound();
  }
}
