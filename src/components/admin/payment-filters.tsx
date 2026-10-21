"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import type { PaymentStatus } from "@/lib/constants";

// Native <select> kept (no JS-driven listbox needed here), but sized and stated to match
// the Input primitive so the filter bar doesn't mix a 44px input with a 36px browser
// default. `appearance-none` plus an inlined chevron keeps the arrow consistent across
// platforms, where the native one varies wildly.
const SELECT_CLASS =
  "h-[44px] min-w-40 appearance-none rounded-md border border-input bg-card bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat py-2.5 pr-9 pl-3.5 text-base md:text-body-sm text-foreground transition-colors outline-none hover:border-primary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/10 bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 fill=%22none%22 stroke=%22%2364748b%22 stroke-width=%222%22 stroke-linecap=%22round%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')]";

const STATUS_OPTIONS: { value: PaymentStatus | ""; label: string }[] = [
  { value: "", label: "ทุกสถานะ" },
  { value: "pending_review", label: "รอตรวจสอบ" },
  { value: "unpaid", label: "ยังไม่จ่าย" },
  { value: "rejected", label: "ถูกปฏิเสธ" },
  { value: "paid", label: "จ่ายแล้ว" },
  { value: "paid_by_credit", label: "จ่ายด้วยเครดิต" },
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
  initial,
}: {
  collections: { id: string; title: string }[];
  initial: PaymentFiltersValue;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [values, setValues] = useState(initial);
  const appliedFilterCount = [
    values.collectionId,
    values.status,
    values.q,
    values.duplicate,
    values.mismatch,
    values.overdue,
  ].filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterSummary = [
    values.status && STATUS_OPTIONS.find((option) => option.value === values.status)?.label,
    values.collectionId && collections.find((collection) => collection.id === values.collectionId)?.title,
    values.q && `คำค้นหา ${values.q}`,
    values.duplicate && "สงสัยว่าซ้ำ",
    values.mismatch && "ยอดไม่ตรง",
    values.overdue && "เกินกำหนด",
  ].filter((label): label is string => Boolean(label));

  function apply(next: PaymentFiltersValue) {
    setValues(next);
    const params = new URLSearchParams();
    if (next.collectionId) params.set("collectionId", next.collectionId);
    if (next.status) params.set("status", next.status);
    if (next.q) params.set("q", next.q);
    if (next.duplicate) params.set("duplicate", "1");
    if (next.mismatch) params.set("mismatch", "1");
    if (next.overdue) params.set("overdue", "1");
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2 text-left text-body-sm font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 md:hidden"
        aria-expanded={filtersOpen}
        aria-controls="payment-filters-panel"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <SlidersHorizontalIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          <span className="shrink-0 whitespace-nowrap">ตัวกรอง</span>
          {appliedFilterCount > 0 ? (
            <>
              <span className="sr-only">กำลังใช้ {appliedFilterCount} ตัวกรอง</span>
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
            <span className="min-w-0 font-normal text-subtle-foreground">ยังไม่ใช้ตัวกรอง</span>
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
            <Label htmlFor="filter-status">สถานะ</Label>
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
            <Label htmlFor="filter-collection">รายการเก็บเงิน</Label>
            <select
              id="filter-collection"
              className={`${SELECT_CLASS} w-full`}
              value={values.collectionId}
              onChange={(e) => apply({ ...values, collectionId: e.target.value })}
            >
              <option value="">ทั้งหมด</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2">
            <Label htmlFor="filter-q">ชื่อ / รหัสนักศึกษา</Label>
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
              <Button type="button" className="min-h-11 shrink-0" onClick={() => apply(values)}>
                ค้นหา
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              checked={values.duplicate}
              onCheckedChange={(checked) => apply({ ...values, duplicate: checked === true })}
            />
            สงสัยว่าซ้ำ
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              checked={values.mismatch}
              onCheckedChange={(checked) => apply({ ...values, mismatch: checked === true })}
            />
            ยอดไม่ตรง
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm">
            <Checkbox
              checked={values.overdue}
              onCheckedChange={(checked) => apply({ ...values, overdue: checked === true })}
            />
            เกินกำหนด
          </label>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              apply({ collectionId: "", status: "", q: "", duplicate: false, mismatch: false, overdue: false })
            }
          >
            ล้างตัวกรอง
          </Button>
        </div>
      </div>
    </div>
  );
}
