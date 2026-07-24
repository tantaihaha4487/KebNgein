"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import type { PaymentStatus } from "@/lib/constants";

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
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-status">สถานะ</Label>
          <select
            id="filter-status"
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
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

        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-collection">รายการเก็บเงิน</Label>
          <select
            id="filter-collection"
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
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

        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-q">ชื่อ / รหัสนักศึกษา</Label>
          <Input
            id="filter-q"
            className="h-9 w-48"
            value={values.q}
            onChange={(e) => setValues((prev) => ({ ...prev, q: e.target.value }))}
            onBlur={() => apply(values)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply(values);
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={values.duplicate}
            onCheckedChange={(checked) => apply({ ...values, duplicate: checked === true })}
          />
          สงสัยว่าซ้ำ
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={values.mismatch}
            onCheckedChange={(checked) => apply({ ...values, mismatch: checked === true })}
          />
          ยอดไม่ตรง
        </label>
        <label className="flex items-center gap-2 text-sm">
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
  );
}
