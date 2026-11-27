import { adminUiAdminPaginationMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import Link from "next/link";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type QueryValue = string | string[] | undefined;

export function AdminPagination({
  basePath,
  currentPage,
  pageSize,
  totalItems,
  query,
  itemLabel = messages.entry,
}: {
  basePath: string;
  currentPage: number;
  pageSize: number;
  totalItems: number;
  query: Record<string, QueryValue>;
  itemLabel?: string;
}) {
  const pageCount = Math.ceil(totalItems / pageSize);
  if (pageCount <= 1) return null;

  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, totalItems);
  const hrefFor = (page: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      const firstValue = Array.isArray(value) ? value[0] : value;
      if (firstValue) params.set(key, firstValue);
    }
    params.set("page", String(page));
    return `${basePath}?${params.toString()}`;
  };

  return (
    <nav
      aria-label={messages.ariaLabel}
      className="flex flex-col gap-3 border-t border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
    >
      <p role="status" aria-live="polite" className="text-caption text-subtle-foreground">{messages.copy}{start.toLocaleString("th-TH")}–{end.toLocaleString("th-TH")}{messages.copy2}{totalItems.toLocaleString("th-TH")} {itemLabel}{messages.copy3}{currentPage.toLocaleString("th-TH")}{messages.copy2}{pageCount.toLocaleString("th-TH")}
      </p>
      <div className="flex items-center justify-between gap-2 sm:justify-end">
        {currentPage > 1 ? (
          <Link href={hrefFor(currentPage - 1)} className={buttonVariants({ variant: "outline", className: "min-w-28" })}>
            <ArrowLeftIcon aria-hidden />{messages.copy4}</Link>
        ) : (
          <span aria-disabled="true" className={cn(buttonVariants({ variant: "outline", className: "min-w-28 pointer-events-none opacity-50" }))}>
            <ArrowLeftIcon aria-hidden />{messages.copy4}</span>
        )}
        {currentPage < pageCount ? (
          <Link href={hrefFor(currentPage + 1)} className={buttonVariants({ variant: "outline", className: "min-w-28" })}>{messages.copy5}<ArrowRightIcon aria-hidden />
          </Link>
        ) : (
          <span aria-disabled="true" className={cn(buttonVariants({ variant: "outline", className: "min-w-28 pointer-events-none opacity-50" }))}>{messages.copy5}<ArrowRightIcon aria-hidden />
          </span>
        )}
      </div>
    </nav>
  );
}
