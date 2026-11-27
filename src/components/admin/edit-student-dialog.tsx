import { adminEditStudentDialogMessages as messages } from "@/i18n/messages/th/admin/admin";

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
      {!hideTrigger && <DialogTrigger render={<Button size="sm" variant="outline" />}>{messages.edit}</DialogTrigger>}
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{messages.copy}</DialogTitle>
          <DialogDescription>
            {studentIdLocked
              ? messages.text
              : messages.text2}
          </DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/students/${studentRecordId}`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-studentId-${studentRecordId}`}>{messages.studentId}</Label>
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
            <Label htmlFor={`edit-fullName-${studentRecordId}`}>{messages.fullName}</Label>
            <Input id={`edit-fullName-${studentRecordId}`} name="fullName" defaultValue={fullName} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-nickname-${studentRecordId}`}>{messages.copy2}</Label>
            <Input id={`edit-nickname-${studentRecordId}`} name="nickname" defaultValue={nickname ?? ""} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-rosterEmail-${studentRecordId}`}>{messages.copy3}</Label>
            <Input
              id={`edit-rosterEmail-${studentRecordId}`}
              name="rosterEmail"
              type="email"
              defaultValue={rosterEmail ?? ""}
            />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">{messages.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
