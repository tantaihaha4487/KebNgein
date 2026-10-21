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
import type { StudentRecordStatus } from "@/lib/constants";

export function EditStudentDialog({
  studentRecordId,
  studentId,
  fullName,
  nickname,
  rosterEmail,
  status,
  hideTrigger = false,
  open,
  onOpenChange,
  finalFocus,
}: {
  studentRecordId: string;
  studentId: string;
  fullName: string;
  nickname: string | null;
  rosterEmail: string | null;
  status: StudentRecordStatus;
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const studentIdLocked = status === "linked";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {!hideTrigger && <DialogTrigger render={<Button size="sm" variant="outline" />}>แก้ไข</DialogTrigger>}
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>แก้ไขข้อมูลนักศึกษา</DialogTitle>
          <DialogDescription>
            {studentIdLocked
              ? "รหัสนักศึกษาแก้ไขไม่ได้ เนื่องจากเชื่อมกับบัญชีผู้ใช้แล้ว"
              : "แก้ไขข้อมูลนักศึกษาที่ยังไม่ได้เชื่อมบัญชี"}
          </DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/students/${studentRecordId}`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-studentId-${studentRecordId}`}>รหัสนักศึกษา</Label>
            <Input
              id={`edit-studentId-${studentRecordId}`}
              name="studentId"
              inputMode="numeric"
              maxLength={STUDENT_ID_LENGTH}
              defaultValue={studentId}
              disabled={studentIdLocked}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-fullName-${studentRecordId}`}>ชื่อ-นามสกุล</Label>
            <Input id={`edit-fullName-${studentRecordId}`} name="fullName" defaultValue={fullName} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-nickname-${studentRecordId}`}>ชื่อเล่น (ไม่บังคับ)</Label>
            <Input id={`edit-nickname-${studentRecordId}`} name="nickname" defaultValue={nickname ?? ""} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-rosterEmail-${studentRecordId}`}>อีเมล (ไม่บังคับ)</Label>
            <Input
              id={`edit-rosterEmail-${studentRecordId}`}
              name="rosterEmail"
              type="email"
              defaultValue={rosterEmail ?? ""}
            />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">
              บันทึกการแก้ไข
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
