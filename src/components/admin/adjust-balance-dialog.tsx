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
import { Textarea } from "@/components/ui/textarea";

export function AdjustBalanceDialog({ userId, userName, cohortCode }: { userId: string; userName: string; cohortCode: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>ปรับยอดคงเหลือ</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ปรับยอดคงเหลือของ {userName}</DialogTitle>
          <DialogDescription>
            ใส่จำนวนบวกเพื่อเพิ่มเครดิต หรือจำนวนลบเพื่อเพิ่มยอดค้างชำระ การปรับนี้จะถูกบันทึกในประวัติยอดคงเหลือ
          </DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/${cohortCode}/members/${userId}/adjust-balance`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`amount-${userId}`}>จำนวนเงิน (฿)</Label>
            <Input id={`amount-${userId}`} name="amountBaht" type="number" step="0.01" required placeholder="เช่น 50 หรือ -50" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${userId}`}>เหตุผล</Label>
            <Textarea id={`reason-${userId}`} name="reason" required placeholder="เช่น ปรับยอดจากการโอนผิดรายการ" />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">
              ยืนยันปรับยอด
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
