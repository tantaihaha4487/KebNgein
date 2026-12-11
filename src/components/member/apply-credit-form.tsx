"use client";

import { memberApplyCreditFormMessages as messages } from "@/i18n/messages/th/member/member";


import { useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { toast } from "sonner";
import { CheckCircle2Icon, Loader2Icon, WalletIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentSheetDone } from "@/components/member/payment-sheet";
import { DURATION, EASE_OUT } from "@/lib/motion";

export function ApplyCreditForm({
  paymentId,
  netAmountDueSatang,
  balanceSatang,
  creditAppliedSatang,
}: {
  paymentId: string;
  netAmountDueSatang: number;
  balanceSatang: number;
  creditAppliedSatang: number;
}) {
  const router = useRouter();
  const sheetDone = useContext(PaymentSheetDone);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);

  const remainingSatang = netAmountDueSatang - creditAppliedSatang;
  const fullyCovered = remainingSatang <= 0;

  async function submit() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/member/payments/${paymentId}/apply-credit`, { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? messages.errorToast);
        setConfirming(false);
        return;
      }
      // Same beat as the slip form: hold the confirmation before re-rendering, so spending
      // money resolves visibly instead of the page silently rearranging.
      setSucceeded(true);
      toast.success(
        fullyCovered ? messages.successToast : messages.successToast2
      );
      setTimeout(() => (sheetDone ? sheetDone() : router.refresh()), 900);
    } catch {
      // A rejected fetch (offline, dropped connection) never reaches the branches above, so
      // without this the panel just sits there and the member cannot tell whether they spent
      // their credit. The request may in fact have landed, hence "ตรวจสอบยอดอีกครั้ง".
      toast.error(messages.errorToast2);
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-body-sm">
        <div className="flex flex-col gap-1">
          <dt className="text-subtle-foreground">{messages.copy}</dt>
          <dd className="font-medium text-success-foreground">
            <MoneyAmount satang={balanceSatang} />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-subtle-foreground">
            {fullyCovered ? messages.text : messages.required}
          </dt>
          <dd className="font-medium text-foreground">
            <MoneyAmount satang={Math.max(remainingSatang, 0)} />
          </dd>
        </div>
      </dl>

      <AnimatePresence mode="wait">
        {confirming && !succeeded ? (
          <m.div
            key="confirm"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
            className="flex flex-col gap-3"
          >
            <p className="text-body-sm text-foreground">{messages.confirm}{" "}
              <MoneyAmount satang={creditAppliedSatang} className="font-medium" />{" "}{messages.copy2}{" "}
              {fullyCovered ? (
                messages.text2
              ) : (
                <>{messages.copy3}<MoneyAmount satang={remainingSatang} /></>
              )}{" "}{messages.copy4}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={submit} disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />{messages.loading}</>
                ) : (
                  messages.confirm2
                )}
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={submitting}>{messages.cancel}</Button>
            </div>
          </m.div>
        ) : (
          <m.div
            key="trigger"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
          >
            <Button
              size="lg"
              onClick={() => setConfirming(true)}
              disabled={succeeded}
              className="w-full sm:w-auto"
            >
              {succeeded ? (
                <>
                  <CheckCircle2Icon aria-hidden />{messages.successToast2}</>
              ) : (
                <>
                  <WalletIcon aria-hidden />{messages.copy5}<MoneyAmount satang={creditAppliedSatang} />
                </>
              )}
            </Button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
