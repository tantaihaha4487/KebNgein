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

export function ToggleBillingCycleDialog({
  billingCycleId,
  cohortCode,
  name,
  active,
}: {
  billingCycleId: string;
  cohortCode: string;
  name: string;
  active: boolean;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
        {active ? "หยุดชั่วคราว" : "เปิดใช้งาน"}
      </AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{active ? `หยุดรอบ "${name}" ชั่วคราว?` : `เปิดใช้งานรอบ "${name}"?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {active
              ? "ระบบจะไม่สร้างรายการเก็บเงินใหม่จากรอบนี้จนกว่าจะเปิดใช้งานอีกครั้ง"
              : "ระบบจะเริ่มสร้างรายการเก็บเงินตามรอบนี้อีกครั้งเมื่อถึงกำหนด"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>ยกเลิก</AlertDialogCancel>
          <form action={`/api/admin/${cohortCode}/billing-cycles/${billingCycleId}/toggle-active`} method="POST">
            <AlertDialogAction type="submit" variant={active ? "destructive" : "default"}>
              ยืนยัน
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
