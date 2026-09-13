"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";

export type BulkPaymentRow = {
  id: string;
  collectionTitle: string;
  memberName: string;
  studentId: string;
  netAmountDueSatang: number;
  submittedPaidAmountSatang: number | null;
  status: PaymentStatus;
  displayStatus: PaymentStatus;
  dueDate: string;
  hasMismatch: boolean;
  hasDuplicate: boolean;
};

type BulkApproveResult = { paymentId: string; ok: boolean; error?: string };

export function BulkApproveBar({ rows }: { rows: BulkPaymentRow[] }) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const selectableRows = rows.filter(
    (row) => row.status === "pending_review" && !row.hasMismatch && !row.hasDuplicate && row.submittedPaidAmountSatang != null
  );
  const selectableIds = selectableRows.map((row) => row.id);
  const selectedSet = new Set(selectedIds);

  function toggle(id: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((selectedId) => selectedId !== id)
    );
  }

  function selectExactMatches() {
    setSelectedIds(selectableIds);
  }

  async function approveSelected() {
    if (selectedIds.length === 0 || submitting) return;
    if (!window.confirm(`ยืนยันอนุมัติสลิปที่เลือก ${selectedIds.length} รายการหรือไม่`)) return;

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/payments/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentIds: selectedIds }),
      });
      const data = (await response.json().catch(() => null)) as { results?: BulkApproveResult[]; error?: string } | null;
      if (!response.ok || !data?.results) {
        toast.error(data?.error ?? "อนุมัติไม่สำเร็จ");
        return;
      }

      const approvedCount = data.results.filter((result) => result.ok).length;
      const skippedCount = data.results.length - approvedCount;
      if (skippedCount > 0) {
        toast.warning(`อนุมัติแล้ว ${approvedCount} รายการ, ข้าม ${skippedCount} รายการ`);
      } else {
        toast.success(`อนุมัติแล้ว ${approvedCount} รายการ`);
      }
      setSelectedIds([]);
      router.refresh();
    } catch {
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {/*
        The action bar sits above the table, not below it. A bottom-anchored bar is unreachable
        on a phone: `sticky bottom-*` renders below the fold, and `fixed` resolves against the
        page's framer-motion transform instead of the viewport, so the results card paints over
        it. Anchoring to the top sidesteps both (caught by the mobile-chromium E2E run).
      */}
      {selectableRows.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-card p-3 shadow-lg">
          <div className="flex items-center gap-2 text-body-sm">
            <span>เลือกแล้ว {selectedIds.length} รายการ</span>
            <Button type="button" size="sm" variant="ghost" onClick={selectExactMatches} disabled={submitting}>
              เลือกยอดตรงทั้งหมด ({selectableRows.length})
            </Button>
          </div>
          <Button type="button" onClick={approveSelected} disabled={selectedIds.length === 0 || submitting}>
            {submitting ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
            อนุมัติที่เลือก
          </Button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>รายการ ({rows.length})</CardTitle>
          <CardDescription>รายการที่รอตรวจสอบจะแสดงก่อนเสมอ เลือกได้เฉพาะยอดตรงและไม่พบสลิปซ้ำ</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">เลือก</TableHead>
                <TableHead>รายการเก็บเงิน</TableHead>
                <TableHead>ชื่อ</TableHead>
                <TableHead>รหัสนักศึกษา</TableHead>
                <TableHead>ยอดที่ต้องจ่าย</TableHead>
                <TableHead>ยอดที่แจ้ง</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const canSelect = selectableIds.includes(row.id);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="text-center">
                      {row.status === "pending_review" ? (
                        <Checkbox
                          aria-label={`เลือกรายการ ${row.memberName}`}
                          checked={selectedSet.has(row.id)}
                          disabled={!canSelect || submitting}
                          onCheckedChange={(checked) => toggle(row.id, checked === true)}
                        />
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell>{row.collectionTitle}</TableCell>
                    <TableCell>{row.memberName}</TableCell>
                    <TableCell>{row.studentId}</TableCell>
                    <TableCell><MoneyAmount satang={row.netAmountDueSatang} /></TableCell>
                    <TableCell>
                      {row.submittedPaidAmountSatang == null ? (
                        "-"
                      ) : (
                        <MoneyAmount
                          satang={row.submittedPaidAmountSatang}
                          className={row.hasMismatch ? "font-medium text-destructive" : undefined}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <PaymentStatusBadge status={row.status} dueDate={new Date(row.dueDate)} />
                        {row.hasDuplicate && <Badge variant="destructive">สงสัยซ้ำ</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/admin/payments/${row.id}`} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                        ดูรายละเอียด
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

    </>
  );
}
