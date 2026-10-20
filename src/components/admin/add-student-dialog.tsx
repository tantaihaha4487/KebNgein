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

export function AddStudentDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button />}>เพิ่มนักศึกษา</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เพิ่มรายชื่อนักศึกษา</DialogTitle>
          <DialogDescription>รหัสนักศึกษาต้องไม่ซ้ำกับที่มีอยู่ในระบบ</DialogDescription>
        </DialogHeader>
        <form action="/api/admin/system/students" method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-studentId">รหัสนักศึกษา</Label>
            <Input id="add-studentId" name="studentId" inputMode="numeric" maxLength={STUDENT_ID_LENGTH} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-fullName">ชื่อ-นามสกุล</Label>
            <Input id="add-fullName" name="fullName" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-nickname">ชื่อเล่น (ไม่บังคับ)</Label>
            <Input id="add-nickname" name="nickname" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-rosterEmail">อีเมล (ไม่บังคับ)</Label>
            <Input id="add-rosterEmail" name="rosterEmail" type="email" />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">
              เพิ่มนักศึกษา
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
