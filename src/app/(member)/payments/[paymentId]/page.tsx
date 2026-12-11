import { memberPaymentsPaymentIdPageMessages as messages } from "@/i18n/messages/th/payments/app";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { FadeIn } from "@/components/motion/fade-in";
import { loadPaymentDetail } from "@/components/member/payment-detail/load-payment-detail";
import { PaymentDetailView } from "@/components/member/payment-detail/payment-detail-view";

export default async function PaymentDetailPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const data = await loadPaymentDetail((await params).paymentId);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-6">
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-2 text-body-sm text-subtle-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
      >
        <ArrowLeftIcon className="size-4" aria-hidden />{messages.copy}</Link>
      <FadeIn>
        <PaymentDetailView data={data} showTitle />
      </FadeIn>
    </main>
  );
}
