import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { approvePayment } from "@/lib/billing/approve-payment";

type ApproveBody = {
  paidAmountBaht?: number;
  note?: string | null;
  correctedOcr?: {
    amountBaht?: number;
    dateTime?: string;
    referenceId?: string;
  };
};

/** Requirement §17.4: admin approves a pending_review payment. */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }

  const body = (await request.json()) as ApproveBody;
  if (!isValidPositiveAmountBaht(body.paidAmountBaht)) {
    return NextResponse.json({ error: "กรุณากรอกยอดที่จ่ายจริงให้ถูกต้อง" }, { status: 400 });
  }
  const result = await approvePayment({
    paymentId,
    paidAmountSatang: bahtToSatang(body.paidAmountBaht),
    note: body.note,
    correctedOcr: body.correctedOcr,
    admin,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
