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
import { DEFAULT_DUE_IN_DAYS } from "@/lib/constants";

export function AddBillingCycleDialog() {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Dialog>
      <DialogTrigger render={<Button />}>สร้างรอบเก็บเงิน</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>สร้างรอบเก็บเงินประจำ</DialogTitle>
          <DialogDescription>ระบบจะสร้างรายการเก็บเงินอัตโนมัติตามรอบที่กำหนด</DialogDescription>
        </DialogHeader>
        <form action="/api/admin/billing-cycles" method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-name">ชื่อรอบ</Label>
            <Input id="cycle-name" name="name" placeholder="เช่น ค่าส่วนกลางรายเดือน" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-title-template">หัวข้อรายการเก็บเงิน</Label>
            <Input
              id="cycle-title-template"
              name="collectionTitleTemplate"
              placeholder="เช่น ค่าส่วนกลางประจำเดือน {date}"
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-amount">จำนวนเงินต่อคน (บาท)</Label>
            <Input id="cycle-amount" name="amountBaht" type="number" step="0.01" min="0.01" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cycle-interval">ทุก ๆ (วัน)</Label>
              <Input id="cycle-interval" name="intervalDays" type="number" step="1" min="1" defaultValue={30} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cycle-due-in-days">ครบกำหนดใน (วัน)</Label>
              <Input
                id="cycle-due-in-days"
                name="dueInDays"
                type="number"
                step="1"
                min="1"
                defaultValue={DEFAULT_DUE_IN_DAYS}
                required
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-start-date">วันที่เริ่มรอบแรก</Label>
            <Input id="cycle-start-date" name="startDate" type="date" defaultValue={today} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-description">คำอธิบาย/เหตุผล (ไม่บังคับ)</Label>
            <Textarea id="cycle-description" name="description" rows={2} />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">
              สร้างรอบเก็บเงิน
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
