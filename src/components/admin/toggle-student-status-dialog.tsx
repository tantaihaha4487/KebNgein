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
}: {
  studentRecordId: string;
  fullName: string;
  status: StudentRecordStatus;
}) {
  const isDisabled = status === "disabled";

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button
        size="sm"
        variant="outline"
        className={!isDisabled ? "border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive" : undefined}
      />}>
        {isDisabled ? "เปิดใช้งาน" : "ปิดใช้งาน"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isDisabled ? `เปิดใช้งาน ${fullName}?` : `ปิดใช้งาน ${fullName}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {isDisabled
              ? "นักศึกษาจะกลับมาเป็นข้อมูลที่ใช้งานได้ตามปกติ"
              : "นักศึกษาจะถูกยกเว้นจากรายการเก็บเงินในอนาคต ประวัติการจ่ายเงินเดิมจะยังคงอยู่"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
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
