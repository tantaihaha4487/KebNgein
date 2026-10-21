import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { STUDENT_ID_LENGTH } from "@/lib/constants";

export function ApproveUserDialog({
  userId,
  userName,
  defaultStudentId,
  triggerClassName,
}: {
  userId: string;
  userName: string;
  defaultStudentId: string;
  triggerClassName?: string;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" className={triggerClassName} />}>อนุมัติ</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>อนุมัติ {userName}</DialogTitle>
          <DialogDescription>
            ยืนยัน/แก้ไขรหัสนักศึกษาและชื่อ ระบบจะสร้างหรือเชื่อมข้อมูลนักศึกษาให้อัตโนมัติ
          </DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/users/${userId}/approve`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`studentId-${userId}`}>รหัสนักศึกษา</Label>
            <Input
              id={`studentId-${userId}`}
              name="studentId"
              inputMode="numeric"
              maxLength={STUDENT_ID_LENGTH}
              defaultValue={defaultStudentId}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`fullName-${userId}`}>ชื่อ-นามสกุล (สำหรับข้อมูลนักศึกษา)</Label>
            <Input id={`fullName-${userId}`} name="fullName" defaultValue={userName} />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">
              ยืนยันอนุมัติ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
