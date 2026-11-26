"use client";

import { DUPLICATE_SLIP_TRANSACTION } from "@/lib/billing/slip-transaction";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CheckIcon, CopyIcon, InboxIcon, Loader2Icon, TriangleAlertIcon, XIcon } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/checkbox";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { StickyActionBar } from "@/components/admin-ui/sticky-action-bar";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";

export type BulkPaymentRow = {
  id: string;
  collectionTitle: string;
  memberName: string;
  studentId: string;
  netAmountDueSatang: number;
  submittedPaidAmountSatang: number | null;
  slipSubmissionId: string | null;
  status: PaymentStatus;
  displayStatus: PaymentStatus;
  dueDate: string;
  hasMismatch: boolean;
  hasDuplicate: boolean;
  transactionNotice: "used" | "other_bank" | "mismatch" | "unreadable" | "unchecked" | null;
};

const transactionNotices = {
  used: DUPLICATE_SLIP_TRANSACTION,
  other_bank: "เลขรายการนี้เคยใช้กับธนาคารอื่น",
  mismatch: "เลขจาก QR กับ OCR ไม่ตรงกัน",
  unreadable: "อ่าน QR ไม่ได้",
  unchecked: "ยังไม่ได้อ่าน QR เปิดดูรายตัว",
};

function TransactionNotice({ notice }: { notice: keyof typeof transactionNotices }) {
  return (
    <span className={cn("inline-flex items-center gap-1", notice === "used" ? "text-destructive-hover" : "text-warning-foreground")}>
      <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden />
      {transactionNotices[notice]}
    </span>
  );
}

type BulkApproveResult = { paymentId: string; ok: boolean; error?: string };

export function BulkApproveBar({
  rows,
  cohortCode,
  toolbar,
}: {
  rows: BulkPaymentRow[];
  cohortCode: string;
  toolbar: ReactNode;
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const selectableRows = rows.filter(
    (row) => row.status === "pending_review" && !row.hasMismatch && !row.hasDuplicate &&
      !row.transactionNotice && row.submittedPaidAmountSatang != null
  );
  const selectableIds = selectableRows.map((row) => row.id);
  const selectedSet = new Set(selectedIds);
  const pendingCount = rows.filter((row) => row.status === "pending_review").length;

  function toggle(id: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((selectedId) => selectedId !== id)
    );
  }

  async function approveSelected() {
    if (selectedIds.length === 0 || submitting) return;

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/" + cohortCode + "/payments/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentIds: selectedIds,
          slipSubmissionIds: Object.fromEntries(rows.filter((row) => selectedSet.has(row.id)).map((row) => [row.id, row.slipSubmissionId])),
        }),
      });
      const data = (await response.json().catch(() => null)) as { results?: BulkApproveResult[]; error?: string } | null;
      if (!response.ok || !data?.results) {
        toast.error(data?.error ?? "อนุมัติไม่สำเร็จ");
        return;
      }

      const approvedCount = data.results.filter((result) => result.ok).length;
      const skippedCount = data.results.length - approvedCount;
      if (skippedCount > 0) {
        toast.warning("อนุมัติแล้ว " + approvedCount + " รายการ, ข้าม " + skippedCount + " รายการ");
      } else {
        toast.success("อนุมัติแล้ว " + approvedCount + " รายการ");
      }
      setSelectedIds([]);
      setConfirmOpen(false);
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
        on a phone: sticky bottom positioning renders below the fold, and fixed resolves against
        the page transition transform instead of the viewport. Top anchoring avoids both issues.
      */}
      <StickyActionBar open={selectableRows.length > 0} label="การอนุมัติสลิปที่เลือก">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-body-sm">
            <span>เลือกแล้ว {selectedIds.length} รายการ</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedIds(selectableIds)} disabled={submitting}>
              เลือกยอดตรงทั้งหมด ({selectableRows.length})
            </Button>
          </div>
          <Button className="w-full sm:w-auto" type="button" onClick={() => setConfirmOpen(true)} disabled={selectedIds.length === 0 || submitting}>
            {submitting ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
            อนุมัติที่เลือก
          </Button>
        </div>
      </StickyActionBar>

      <DataPanel
        title="รายการ"
        count={rows.length}
        description="รายการรอตรวจสอบจะแสดงก่อน เลือกอนุมัติได้เฉพาะยอดตรงและไม่พบสลิปซ้ำ"
        toolbar={toolbar}
      >
        {rows.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={InboxIcon}
              title="ไม่พบรายการ"
              description="ยังไม่มีรายการ หรือไม่มีรายการตรงกับตัวกรองที่เลือก"
              action={<Link href={"/admin/" + cohortCode + "/payments?status=all"} className={buttonVariants({ variant: "secondary" })}><XIcon aria-hidden />ล้างตัวกรอง</Link>}
            />
          </div>
        ) : (
          <>
            <RowCardList className="@4xl/page:hidden" role="list" aria-label="รายการชำระเงิน">
              {rows.map((row) => {
                const canSelect = selectableIds.includes(row.id);
                return (
                  <div key={row.id} role="listitem">
                    <RowCard
                      title={(
                        <span className="flex min-w-0 items-center gap-2">
                          {row.status === "pending_review" && (
                            <span className="relative z-10 flex min-h-11 shrink-0 items-center">
                              <Checkbox
                                aria-label={"เลือกสลิปของ " + row.memberName}
                                checked={selectedSet.has(row.id)}
                                disabled={!canSelect || submitting}
                                onCheckedChange={(checked) => toggle(row.id, checked === true)}
                              />
                            </span>
                          )}
                          <span className="break-words">{row.memberName}</span>
                        </span>
                      )}
                      subtitle={(
                        <span className="flex flex-col gap-0.5">
                          <span className="font-mono">รหัสนักศึกษา {row.studentId}</span>
                          <span>{row.collectionTitle}</span>
                        </span>
                      )}
                      status={<PaymentStatusBadge status={row.status} dueDate={new Date(row.dueDate)} />}
                      amount={(
                        <dl className="grid grid-cols-2 gap-3 text-left">
                          <div className="min-w-0">
                            <dt className="text-caption text-subtle-foreground">ยอดที่ต้องจ่าย</dt>
                            <dd className="font-medium text-foreground"><MoneyAmount satang={row.netAmountDueSatang} /></dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-caption text-subtle-foreground">ยอดที่แจ้ง</dt>
                            <dd className={cn("font-medium", row.hasMismatch ? "text-warning-foreground" : "text-foreground")}>
                              {row.submittedPaidAmountSatang == null ? "ยังไม่มีข้อมูล" : <MoneyAmount satang={row.submittedPaidAmountSatang} />}
                            </dd>
                          </div>
                        </dl>
                      )}
                    >
                      {(row.hasMismatch || row.hasDuplicate || (row.status === "pending_review" && !canSelect)) && (
                        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-caption">
                          {row.hasMismatch && (
                            <span className="inline-flex items-center gap-1 text-warning-foreground">
                              <TriangleAlertIcon className="size-3.5" aria-hidden />ยอดไม่ตรง
                              {row.submittedPaidAmountSatang != null && (
                                <span>· ต่าง <MoneyAmount satang={Math.abs(row.submittedPaidAmountSatang - row.netAmountDueSatang)} /></span>
                              )}
                            </span>
                          )}
                          {row.hasDuplicate && row.transactionNotice !== "used" && <span className="inline-flex items-center gap-1 text-destructive-hover"><CopyIcon className="size-3.5" aria-hidden />สลิปซ้ำ</span>}
                          {row.transactionNotice && <TransactionNotice notice={row.transactionNotice} />}
                          {row.status === "pending_review" && !canSelect && !row.hasMismatch && !row.hasDuplicate && !row.transactionNotice && (
                            <span className="text-subtle-foreground">ตรวจข้อมูลก่อนอนุมัติ</span>
                          )}
                        </div>
                      )}
                      <Link
                        href={"/admin/" + cohortCode + "/payments/" + row.id}
                        className={cn(buttonVariants({ variant: "outline" }), "min-h-11 w-full")}
                      >
                        ดูรายละเอียดสลิป
                      </Link>
                    </RowCard>
                  </div>
                );
              })}
            </RowCardList>

            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 text-center">เลือก</TableHead>
                    <TableHead>สมาชิก</TableHead>
                    <TableHead>รายการเก็บเงิน</TableHead>
                    <TableHead className="text-right">ยอดที่ต้องจ่าย / ยอดที่แจ้ง</TableHead>
                    <TableHead>สถานะ</TableHead>
                    <TableHead className="text-right">การดำเนินการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingCount > 0 && (
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={6}>
                        <div className="flex items-center gap-2 text-body-sm font-medium text-foreground">
                          <Badge variant="warning">รอตรวจสอบ</Badge>
                          <span className="inline-flex items-baseline text-subtle-foreground">
                            <span className="font-money">{pendingCount.toLocaleString("th-TH")}</span>
                            {" "}<span className="text-caption">รายการ</span>
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  {rows.map((row) => {
                    const canSelect = selectableIds.includes(row.id);
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="text-center">
                          {row.status === "pending_review" ? (
                            <Checkbox
                              aria-label={"เลือกรายการ " + row.memberName}
                              checked={selectedSet.has(row.id)}
                              disabled={!canSelect || submitting}
                              onCheckedChange={(checked) => toggle(row.id, checked === true)}
                            />
                          ) : "—"}
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">{row.memberName}</p>
                            <p className="font-mono text-caption text-subtle-foreground">{row.studentId}</p>
                          </div>
                        </TableCell>
                        <TableCell>{row.collectionTitle}</TableCell>
                        <TableCell>
                          <dl className="flex flex-col items-end gap-1 text-right">
                            <div>
                              <dt className="text-caption text-subtle-foreground">ยอดที่ต้องจ่าย</dt>
                              <dd className="font-medium"><MoneyAmount satang={row.netAmountDueSatang} /></dd>
                            </div>
                            <div>
                              <dt className="text-caption text-subtle-foreground">ยอดที่แจ้ง</dt>
                              <dd className={cn("font-medium", row.hasMismatch ? "text-warning-foreground" : "text-foreground")}>
                                {row.submittedPaidAmountSatang == null ? "—" : <MoneyAmount satang={row.submittedPaidAmountSatang} />}
                              </dd>
                            </div>
                          </dl>
                          {(row.hasMismatch || row.hasDuplicate || row.transactionNotice) && (
                            <div className="mt-1 flex flex-col items-end gap-1 text-caption">
                              {row.hasMismatch && (
                                <span className="inline-flex items-center gap-1 text-warning-foreground">
                                  <TriangleAlertIcon className="size-3.5" aria-hidden />ยอดไม่ตรง
                                  {row.submittedPaidAmountSatang != null && (
                                    <span>· ต่าง <MoneyAmount satang={Math.abs(row.submittedPaidAmountSatang - row.netAmountDueSatang)} /></span>
                                  )}
                                </span>
                              )}
                              {row.hasDuplicate && row.transactionNotice !== "used" && <span className="inline-flex items-center gap-1 text-destructive-hover"><CopyIcon className="size-3.5" aria-hidden />สลิปซ้ำ</span>}
                              {row.transactionNotice && <TransactionNotice notice={row.transactionNotice} />}
                            </div>
                          )}
                        </TableCell>
                        <TableCell><PaymentStatusBadge status={row.status} dueDate={new Date(row.dueDate)} /></TableCell>
                        <TableCell className="text-right">
                          <Link href={"/admin/" + cohortCode + "/payments/" + row.id} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                            ดูรายละเอียดสลิป
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </DataPanel>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !submitting && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>อนุมัติสลิป {selectedIds.length.toLocaleString("th-TH")} รายการ?</AlertDialogTitle>
            <AlertDialogDescription>
              ระบบจะบันทึกยอดที่สมาชิกแจ้งเป็นยอดชำระ และปิดรายการเหล่านี้ว่าได้รับเงินแล้ว
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>กลับไปตรวจสอบ</AlertDialogCancel>
            <AlertDialogAction onClick={() => void approveSelected()} disabled={submitting || selectedIds.length === 0}>
              อนุมัติ {selectedIds.length.toLocaleString("th-TH")} รายการ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
