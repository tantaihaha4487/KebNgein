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
        {isAdmin ? "ถอดสิทธิ์แอดมิน" : "ตั้งเป็นแอดมิน"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isAdmin ? `ถอดสิทธิ์แอดมินของ ${userName}?` : `ตั้ง ${userName} เป็นแอดมิน?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {isAdmin
              ? "ผู้ใช้จะไม่สามารถเข้าถึงหน้าแอดมินและจัดการระบบได้อีกต่อไป"
              : "ผู้ใช้จะสามารถจัดการระบบ อนุมัติผู้ใช้ และตั้งค่าต่าง ๆ ได้ทันที"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
          <form action={`/api/admin/users/${userId}/role`} method="POST">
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
