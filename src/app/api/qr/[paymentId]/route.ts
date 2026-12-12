import { apiQrRouteMessages as messages } from "@/i18n/messages/th/payments/api-member";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getCohortSettings } from "@/lib/cohorts";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
import { generatePromptPayQrBuffer } from "@/lib/qr/promptpay";
import { isValidPaymentQrLink, paymentQrVersion } from "@/lib/qr/qr-link";

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * The QR as a real image URL, because in-app browsers cannot save `data:` images. Authorized by
 * the signature rather than a session (see qr-link.ts); every refusal is the same 404, except a
 * genuine link whose bill has since changed: 409, so the page can ask for a reload.
 */
export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const { searchParams } = new URL(request.url);
  if (!mongoose.isValidObjectId(paymentId) || !isValidPaymentQrLink(paymentId, searchParams)) return notFound();

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId, {
    groupId: 1, collectionId: 1, status: 1, netAmountDueSatang: 1,
  }).lean();
  if (!payment || !["unpaid", "rejected"].includes(payment.status) || payment.netAmountDueSatang <= 0) return notFound();

  const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId: payment.groupId }).lean();
  if (!collection || collection.status === "cancelled") return notFound();

  const settings = resolveCollectionPaymentDestination(collection, await getCohortSettings(String(payment.groupId)));
  if (!settings.promptPayId) return notFound();
  if (searchParams.get("v") !== paymentQrVersion(payment.netAmountDueSatang, settings)) {
    // Plain text: a phone browser opened from LINE shows this body to the member.
    return new NextResponse(messages.changed, {
      status: 409,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const png = await generatePromptPayQrBuffer(settings.promptPayId, payment.netAmountDueSatang);
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": `${searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="promptpay-qr.png"`,
      "Cache-Control": "private, no-store",
    },
  });
}
