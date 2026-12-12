import Link from "next/link";
import type { Session } from "next-auth";
import { ArrowRightIcon, WalletIcon } from "lucide-react";
import { adminShellOwnPaymentsMessages as messages } from "@/i18n/messages/th/admin/admin-shell";
import { formatMessage } from "@/i18n/format-message";
import { countOwnOpenPayments } from "@/lib/billing/own-open-payments";

/** An admin who is also a student lands on admin pages, so their own bills have to say so there. */
export async function OwnPaymentsNotice({ user }: { user: Session["user"] }) {
  if (!user.groupId || !user.studentRecordId) return null;
  const count = await countOwnOpenPayments({ userId: user.id, groupId: user.groupId });
  if (count === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-primary/25 bg-primary-soft px-4 py-2">
      <p className="flex items-center gap-2 text-body-sm font-medium text-foreground">
        <WalletIcon className="size-4 shrink-0" aria-hidden />
        {formatMessage(messages.notice, { count: `${count}` })}
      </p>
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 items-center gap-1 rounded-md text-body-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
      >
        {messages.pay}
        <ArrowRightIcon className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
