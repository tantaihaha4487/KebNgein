"use client";

import { useLinkStatus } from "next/link";
import { ChevronRightIcon, Loader2Icon } from "lucide-react";

/** The Payment Sheet renders on the server, so a slow network needs a sign the tap landed. */
export function LinkPendingIcon() {
  const { pending } = useLinkStatus();
  return pending
    ? <Loader2Icon className="size-4 animate-spin" aria-hidden />
    : <ChevronRightIcon className="size-4" aria-hidden />;
}
