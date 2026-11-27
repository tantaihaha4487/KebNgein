import { adminAddStudentDialogMessages as messages } from "@/i18n/messages/th/admin/admin";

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
      <DialogTrigger render={<Button />}>{messages.add}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{messages.add2}</DialogTitle>
          <DialogDescription>{messages.copy}</DialogDescription>
        </DialogHeader>
        <form action="/api/admin/system/students" method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-studentId">{messages.studentId}</Label>
            <Input id="add-studentId" name="studentId" inputMode="numeric" maxLength={STUDENT_ID_LENGTH} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-fullName">{messages.fullName}</Label>
            <Input id="add-fullName" name="fullName" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-nickname">{messages.copy2}</Label>
            <Input id="add-nickname" name="nickname" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-rosterEmail">{messages.copy3}</Label>
            <Input id="add-rosterEmail" name="rosterEmail" type="email" />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">{messages.add}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
