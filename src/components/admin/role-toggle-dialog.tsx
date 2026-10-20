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
import type { UserRole } from "@/lib/constants";

export function RoleToggleDialog({
  userId,
  userName,
  currentRole,
  disableRevoke,
}: {
  userId: string;
  userName: string;
  currentRole: UserRole;
  disableRevoke: boolean;
}) {
  const isAdmin = currentRole === "admin";
  const nextRole = isAdmin ? "member" : "admin";
  const disabled = isAdmin && disableRevoke;

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant={isAdmin ? "destructive" : "outline"} disabled={disabled} />}>
        {isAdmin ? "ถอดสิทธิ์ผู้ดูแลรุ่น" : "ตั้งเป็นผู้ดูแลรุ่น"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isAdmin ? `ถอดสิทธิ์ผู้ดูแลรุ่นของ ${userName}?` : `ตั้ง ${userName} เป็นผู้ดูแลรุ่น?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {isAdmin
              ? "ผู้ใช้จะไม่สามารถจัดการรายการเก็บเงินและการชำระเงินของรุ่นนี้ได้อีกต่อไป"
              : "ผู้ใช้จะจัดการรายการเก็บเงินและการชำระเงินได้เฉพาะรุ่นของตนเอง"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
          <form action={`/api/admin/system/users/${userId}/role`} method="POST">
            <input type="hidden" name="role" value={nextRole} />
            <AlertDialogAction type="submit" variant={isAdmin ? "destructive" : "default"}>
              ยืนยัน
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
