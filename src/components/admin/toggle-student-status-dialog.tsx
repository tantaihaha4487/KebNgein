"use client";

import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { StudentRecordStatus } from "@/lib/constants";

export function ToggleStudentStatusDialog({
  studentRecordId,
  fullName,
  status,
  hideTrigger = false,
  open,
  onOpenChange,
  finalFocus,
}: {
  studentRecordId: string;
  fullName: string;
  status: StudentRecordStatus;
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const isDisabled = status === "disabled";
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {!hideTrigger && <AlertDialogTrigger render={<Button
        size="sm"
        variant="outline"
        className={!isDisabled ? "border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive" : undefined}
      />}>
        {isDisabled ? "เปิดใช้งาน" : "ปิดใช้งาน"}
      </AlertDialogTrigger>}
      <AlertDialogContent initialFocus={cancelRef} finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{isDisabled ? `เปิดใช้งาน ${fullName}?` : `ปิดใช้งาน ${fullName}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {isDisabled
              ? "นักศึกษาจะกลับมาเป็นข้อมูลที่ใช้งานได้ตามปกติ"
              : "นักศึกษาจะถูกยกเว้นจากรายการเก็บเงินในอนาคต ประวัติการจ่ายเงินเดิมจะยังคงอยู่"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>ยกเลิก</AlertDialogCancel>
          <form action={`/api/admin/system/students/${studentRecordId}/toggle-status`} method="POST">
            <AlertDialogAction type="submit" variant={isDisabled ? "default" : "destructive"}>
              ยืนยัน
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
