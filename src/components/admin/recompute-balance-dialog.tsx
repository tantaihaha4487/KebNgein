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

export function RecomputeBalanceDialog({
  userId,
  userName,
  cohortCode,
}: {
  userId: string;
  userName: string;
  cohortCode: string;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
        คำนวณยอดใหม่
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>คำนวณยอดของ {userName} ใหม่?</AlertDialogTitle>
          <AlertDialogDescription>
            ระบบจะรวมประวัติยอดคงเหลือทั้งหมด แล้วแทนที่ยอดแคชปัจจุบัน
            ใช้เมื่อแดชบอร์ดแจ้งว่ายอดไม่ตรงกันเท่านั้น
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
          <form
            action={`/api/admin/${cohortCode}/members/${userId}/recompute-balance`}
            method="POST"
          >
            <AlertDialogAction type="submit">ยืนยันคำนวณใหม่</AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
