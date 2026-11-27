"use client";

import { adminPaymentFiltersMessages as messages } from "@/i18n/messages/th/payments/admin";
import { formatMessage } from "@/i18n/format-message";


import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";

// Native <select> kept (no JS-driven listbox needed here), but sized and stated to match
// the Input primitive so the filter bar doesn't mix a 44px input with a 36px browser
// default. `appearance-none` plus an inlined chevron keeps the arrow consistent across
// platforms, where the native one varies wildly.
const SELECT_CLASS =
  "h-[44px] min-w-40 appearance-none rounded-md border border-input bg-card bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat py-2.5 pr-9 pl-3.5 text-base md:text-body-sm text-foreground transition-colors outline-none hover:border-primary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 fill=%22none%22 stroke=%22%2364748b%22 stroke-width=%222%22 stroke-linecap=%22round%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')]";

const STATUS_OPTIONS: { value: PaymentStatus | "all"; label: string }[] = [
  { value: "all", label: messages.label },
  { value: "pending_review", label: messages.pendingReview },
  { value: "unpaid", label: messages.unpaid },
  { value: "rejected", label: messages.rejected },
  { value: "paid", label: messages.paid },
  { value: "paid_by_credit", label: messages.label2 },
];

export type PaymentFiltersValue = {
  collectionId: string;
  status: string;
  q: string;
  duplicate: boolean;
  mismatch: boolean;
  overdue: boolean;
};

export function PaymentFilters({
  collections,
  statusCounts,
  initial,
}: {
  collections: { id: string; title: string }[];
  statusCounts: { pendingReview: number; all: number };
  initial: PaymentFiltersValue;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [values, setValues] = useState(initial);
  const appliedFilterCount = [
    values.collectionId,
    values.status !== "all" && values.status,
    values.q,
    values.duplicate,
    values.mismatch,
    values.overdue,
  ].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterSummary = [
    values.status && values.status !== "all" && STATUS_OPTIONS.find((option) => option.value === values.status)?.label,
    values.collectionId && collections.find((collection) => collection.id === values.collectionId)?.title,
    values.q && formatMessage(messages.activeFilterSummary, { q: `${values.q}` }),
    values.duplicate && messages.activeFilterSummary2,
    values.mismatch && messages.activeFilterSummary3,
    values.overdue && messages.overdue,
  ].filter((label): label is string => Boolean(label));

  function apply(next: PaymentFiltersValue) {
    const normalized = { ...next, status: next.status || "all" };
    setValues(normalized);
    const params = new URLSearchParams();
    if (normalized.collectionId) params.set("collectionId", normalized.collectionId);
    params.set("status", normalized.status);
    if (normalized.q) params.set("q", normalized.q);
    if (normalized.duplicate) params.set("duplicate", "1");
    if (normalized.mismatch) params.set("mismatch", "1");
    if (normalized.overdue) params.set("overdue", "1");
    router.push(`${pathname}?${params.toString()}`);
  }

  function statusHref(status: "pending_review" | "all") {
    const params = new URLSearchParams();
    if (initial.collectionId) params.set("collectionId", initial.collectionId);
    params.set("status", status);
    if (initial.q) params.set("q", initial.q);
    if (initial.duplicate) params.set("duplicate", "1");
    if (initial.mismatch) params.set("mismatch", "1");
    if (initial.overdue) params.set("overdue", "1");
    return `${pathname}?${params.toString()}`;
  }

  // A translucent badge tint disappears on the solid navy of the selected tab.
  const activeCountClass = "bg-primary-foreground text-primary";

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={messages.ariaLabel} className="grid grid-cols-2 gap-2">
        <Link
          href={statusHref("pending_review")}
          aria-current={initial.status === "pending_review" ? "page" : undefined}
          className={cn(buttonVariants({ variant: initial.status === "pending_review" ? "default" : "outline" }), "min-h-11 justify-between gap-2")}
        >
          <span>{messages.pendingReview}</span>
          <Badge variant="warning" className={cn("shrink-0", initial.status === "pending_review" && activeCountClass)}>{statusCounts.pendingReview.toLocaleString("th-TH")}</Badge>
        </Link>
        <Link
          href={statusHref("all")}
          aria-current={initial.status === "all" ? "page" : undefined}
          className={cn(buttonVariants({ variant: initial.status === "all" ? "default" : "outline" }), "min-h-11 justify-between gap-2")}
        >
          <span>{messages.view}</span>
          <Badge variant="secondary" className={cn("shrink-0", initial.status === "all" && activeCountClass)}>{statusCounts.all.toLocaleString("th-TH")}</Badge>
        </Link>
      </div>
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2 text-left text-body-sm font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:hidden"
        aria-expanded={filtersOpen}
        aria-controls="payment-filters-panel"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <SlidersHorizontalIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          <span className="shrink-0 whitespace-nowrap">{messages.copy}</span>
          {appliedFilterCount > 0 ? (
            <>
              <span className="sr-only">{messages.loading}{appliedFilterCount}{messages.copy2}</span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-1 font-normal">
                {activeFilterSummary.map((label, index) => (
                  <span
                    key={`${index}-${label}`}
                    className="max-w-full rounded-md border border-border bg-secondary px-2 py-0.5 text-caption text-foreground [overflow-wrap:anywhere]"
                  >
                    {label}
                  </span>
                ))}
              </span>
            </>
          ) : (
            <span className="min-w-0 font-normal text-subtle-foreground">{messages.copy3}</span>
          )}
        </span>
        <ChevronDownIcon
          className={`size-4 shrink-0 text-subtle-foreground transition-transform ${filtersOpen ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      <div
        id="payment-filters-panel"
        className={`flex w-full flex-col gap-4 rounded-md border border-border bg-card p-4 md:p-6 ${filtersOpen ? "" : "hidden md:flex"}`}
      >
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1.6fr)]">
          <div className="flex w-full min-w-0 flex-col gap-2">
            <Label htmlFor="filter-status">{messages.status}</Label>
            <select
              id="filter-status"
              className={`${SELECT_CLASS} w-full`}
              value={values.status}
              onChange={(e) => apply({ ...values, status: e.target.value })}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2">
            <Label htmlFor="filter-collection">{messages.collection}</Label>
            <select
              id="filter-collection"
              className={`${SELECT_CLASS} w-full`}
              value={values.collectionId}
              onChange={(e) => apply({ ...values, collectionId: e.target.value })}
            >
              <option value="">{messages.copy4}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2">
            <Label htmlFor="filter-q">{messages.copy5}</Label>
            <div className="flex min-w-0 gap-2">
              <Input
                id="filter-q"
                className="min-w-0 flex-1"
                value={values.q}
                onChange={(e) => setValues((prev) => ({ ...prev, q: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") apply(values);
                }}
              />
              <Button type="button" className="min-h-11 shrink-0" onClick={() => apply(values)}>{messages.search}</Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              aria-label={messages.activeFilterSummary2}
              checked={values.duplicate}
              onCheckedChange={(checked) => apply({ ...values, duplicate: checked === true })}
            />{messages.activeFilterSummary2}</label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              aria-label={messages.activeFilterSummary3}
              checked={values.mismatch}
              onCheckedChange={(checked) => apply({ ...values, mismatch: checked === true })}
            />{messages.activeFilterSummary3}</label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              aria-label={messages.overdue}
              checked={values.overdue}
              onCheckedChange={(checked) => apply({ ...values, overdue: checked === true })}
            />{messages.overdue}</label>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              apply({ collectionId: "", status: "", q: "", duplicate: false, mismatch: false, overdue: false })
            }
          >{messages.copy6}</Button>
        </div>
      </div>
    </div>
  );
}
