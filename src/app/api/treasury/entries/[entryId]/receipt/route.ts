import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { TreasuryEntryModel } from "@/lib/db/models";
import { downloadReceiptFile } from "@/lib/storage/gridfs";

const RECEIPT_NOT_FOUND = "ไม่พบไฟล์ใบเสร็จ";

function notFound() {
  return NextResponse.json({ error: RECEIPT_NOT_FOUND }, { status: 404 });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ entryId: string }> }
) {
  try {
    await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { entryId } = await params;
  if (!mongoose.isValidObjectId(entryId)) return notFound();

  try {
    await dbConnect();
    const entry = await TreasuryEntryModel.findById(entryId, {
      receiptFileId: 1,
      receiptMimeType: 1,
    }).lean();
    if (!entry?.receiptFileId) return notFound();

    const file = await downloadReceiptFile(entry.receiptFileId);
    if (!file) return notFound();

    return new NextResponse(new Uint8Array(file.buffer), {
      headers: {
        "Content-Type": entry.receiptMimeType ?? file.contentType,
        "Cache-Control": "private, max-age=0, no-store",
      },
    });
  } catch {
    return notFound();
  }
}
