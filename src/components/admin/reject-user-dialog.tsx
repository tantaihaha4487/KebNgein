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
import { Textarea } from "@/components/ui/textarea";

export function RejectUserDialog({ userId, userName }: { userId: string; userName: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="destructive" />}>ปฏิเสธ</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ปฏิเสธ {userName}</DialogTitle>
          <DialogDescription>ผู้ใช้จะเห็นเหตุผลนี้และสามารถส่งรหัสนักศึกษาใหม่ได้</DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/users/${userId}/reject`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${userId}`}>เหตุผล</Label>
            <Textarea id={`reason-${userId}`} name="reason" required placeholder="เช่น รหัสนักศึกษาไม่ตรงกับข้อมูล" />
          </div>
          <DialogFooter>
            <Button type="submit" variant="destructive" className="w-full">
              ยืนยันปฏิเสธ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
