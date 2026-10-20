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
import { Label } from "@/components/ui/label";

export type LinkableStudentRecord = {
  id: string;
  studentId: string;
  fullName: string;
  rosterEmail: string | null;
};

/**
 * Makes an active-but-unlinked user (typically a bootstrap admin) billable by attaching
 * an unclaimed Student Record. Kept as a plain form POST like the other admin dialogs, so
 * a native <select> is used rather than the Base UI Select, which would need client state
 * to feed a hidden input.
 */
export function LinkStudentRecordDialog({
  userId,
  userName,
  userEmail,
  availableRecords,
}: {
  userId: string;
  userName: string;
  userEmail: string;
  availableRecords: LinkableStudentRecord[];
}) {
  const hasRecords = availableRecords.length > 0;

  // The roster's own email column is the strongest signal of which record belongs to this
  // user, so a match is sorted first and becomes the preselected option — the common case
  // (a bootstrap admin whose roster row was imported later) becomes a single click.
  const emailMatch = availableRecords.find(
    (record) => record.rosterEmail?.toLowerCase() === userEmail.toLowerCase()
  );
  const orderedRecords = emailMatch
    ? [emailMatch, ...availableRecords.filter((r) => r.id !== emailMatch.id)]
    : availableRecords;

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>เชื่อมรหัสนักศึกษา</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เชื่อมรหัสนักศึกษาให้ {userName}</DialogTitle>
          <DialogDescription>
            ผู้ใช้ที่ยังไม่มีรหัสนักศึกษาจะไม่ถูกรวมในรายการเก็บเงิน แม้จะเปิด &ldquo;รวมแอดมินในรายการเก็บเงิน&rdquo; ไว้แล้วก็ตาม
            เมื่อเชื่อมแล้วจะถูกเรียกเก็บเงินในรายการที่สร้างหลังจากนี้
          </DialogDescription>
        </DialogHeader>

        {hasRecords ? (
          <form
            action={`/api/admin/system/members/${userId}/link-student-record`}
            method="POST"
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor={`studentRecordId-${userId}`}>เลือกรหัสนักศึกษาที่ยังว่าง</Label>
              <select
                id={`studentRecordId-${userId}`}
                name="studentRecordId"
                required
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
              >
                {orderedRecords.map((record) => (
                  <option key={record.id} value={record.id}>
                    {record.studentId} — {record.fullName}
                    {record.id === emailMatch?.id ? " (ตรงกับอีเมลในรายชื่อ)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <DialogFooter>
              <Button type="submit" className="w-full">
                ยืนยันการเชื่อม
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            ยังไม่มีรหัสนักศึกษาที่ว่างอยู่ กรุณาเพิ่มรายชื่อนักศึกษาที่หน้า &ldquo;รายชื่อนักศึกษา&rdquo; ก่อน
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
