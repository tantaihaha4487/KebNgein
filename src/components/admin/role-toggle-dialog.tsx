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

export function RoleToggleDialog({
  userId,
  userName,
  isGroupAdmin,
  cohortCode,
}: {
  userId: string;
  userName: string;
  isGroupAdmin: boolean;
  cohortCode: string;
}) {
  const enabled = !isGroupAdmin;

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant={isGroupAdmin ? "destructive" : "outline"} />}>
        {isGroupAdmin ? "ถอดสิทธิ์ Group admin" : "ตั้งเป็น Group admin"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isGroupAdmin ? `ถอดสิทธิ์ Group admin ของ ${userName}?` : `ตั้ง ${userName} เป็น Group admin?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {isGroupAdmin
              ? "ผู้ใช้จะไม่สามารถจัดการรายการเก็บเงินและการชำระเงินของรุ่นนี้ได้อีกต่อไป"
              : "ผู้ใช้จะจัดการรายการเก็บเงินและการชำระเงินได้เฉพาะรุ่นของตนเอง"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
          <form action={`/api/admin/${cohortCode}/members/${userId}/group-admin`} method="POST">
            <input type="hidden" name="enabled" value={String(enabled)} />
            <AlertDialogAction type="submit" variant={isGroupAdmin ? "destructive" : "default"}>
              ยืนยัน
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
