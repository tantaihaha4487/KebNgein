import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit/log";
import { voidTreasuryEntry } from "@/lib/treasury/entries";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entryId: string }> }
) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { entryId } = await params;
  if (!mongoose.isValidObjectId(entryId)) {
    return NextResponse.json({ error: "รหัสรายการไม่ถูกต้อง" }, { status: 400 });
  }

  let body: { voidReason?: unknown };
  try {
    body = (await request.json()) as { voidReason?: unknown };
  } catch {
    return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }

  const voidReason = typeof body.voidReason === "string" ? body.voidReason.trim() : "";
  if (!voidReason) {
    return NextResponse.json({ error: "กรุณาระบุเหตุผลที่ยกเลิกรายการ" }, { status: 400 });
  }

  const entry = await voidTreasuryEntry(entryId, { id: admin.id }, voidReason);
  if (!entry) {
    return NextResponse.json({ error: "รายการนี้ถูกยกเลิกไปแล้วหรือไม่พบรายการ" }, { status: 409 });
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "treasury",
    action: "entry_voided",
    entityType: "TreasuryEntry",
    entityId: String(entry._id),
    metadata: {
      entryType: entry.entryType,
      amountSatang: entry.amountSatang,
      title: entry.title,
    },
  });

  return NextResponse.json({ ok: true });
}
