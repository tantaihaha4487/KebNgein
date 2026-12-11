import { PaymentSheet } from "@/components/member/payment-sheet";
import { loadPaymentDetail } from "@/components/member/payment-detail/load-payment-detail";
import { PaymentDetailView } from "@/components/member/payment-detail/payment-detail-view";

/** Soft navigation to a payment opens it over the current page; a direct visit gets the full page. */
export default async function PaymentSheetPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const data = await loadPaymentDetail((await params).paymentId);

  return (
    <PaymentSheet key={String(data.payment._id)} title={data.collection.title}>
      <PaymentDetailView data={data} />
    </PaymentSheet>
  );
}
