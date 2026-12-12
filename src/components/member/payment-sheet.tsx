"use client";

import { createContext, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** Set while the forms render inside the sheet: closes it and refreshes the list behind. */
export const PaymentSheetDone = createContext<(() => void) | null>(null);

/** Bottom sheet on phones, centered dialog from md. The URL is the open state. */
export function PaymentSheet({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  // A parallel slot keeps its content after navigating elsewhere, so the path decides.
  const open = usePathname().startsWith("/payments/");
  const popupRef = useRef<HTMLDivElement>(null);
  // A late "done" (the slip form's delayed callback) must not navigate once the sheet was closed.
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);

  function done() {
    if (!openRef.current) return;
    openRef.current = false;
    router.back();
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) router.back(); }}>
      <DialogContent
        ref={popupRef}
        // Focus the sheet itself so phones don't open scrolled to the first control.
        initialFocus={popupRef}
        className="top-auto bottom-0 left-0 flex max-h-[92dvh] w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-b-none p-0 duration-[220ms] data-open:zoom-in-100 data-open:slide-in-from-bottom-8 data-closed:zoom-out-100 data-closed:slide-out-to-bottom-8 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none sm:max-w-full md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[calc(100dvh-2rem)] md:max-w-2xl md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-b-xl lg:max-w-5xl"
      >
        <div className="border-b border-border py-3 pr-16 pl-4 md:pl-6">
          <DialogTitle className="text-h3 wrap-anywhere">{title}</DialogTitle>
        </div>
        <div className="overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-6 md:pb-6">
          <PaymentSheetDone value={done}>{children}</PaymentSheetDone>
        </div>
      </DialogContent>
    </Dialog>
  );
}
