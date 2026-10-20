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
import { satangToBaht } from "@/lib/validation/amount";

export function EditBillingCycleDialog({
  billingCycleId,
  cohortCode,
  name,
  collectionTitleTemplate,
  amountSatang,
  intervalDays,
  dueInDays,
  description,
}: {
  billingCycleId: string;
  cohortCode: string;
  name: string;
  collectionTitleTemplate: string;
  amountSatang: number;
  intervalDays: number;
  dueInDays: number;
  description: string | null;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>แก้ไข</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>แก้ไขรอบเก็บเงิน</DialogTitle>
          <DialogDescription>การแก้ไขมีผลกับรอบถัดไปเท่านั้น ไม่กระทบรายการเก็บเงินที่สร้างไปแล้ว</DialogDescription>
        </DialogHeader>
        <form
          action={`/api/admin/${cohortCode}/billing-cycles/${billingCycleId}`}
          method="POST"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-name-${billingCycleId}`}>ชื่อรอบ</Label>
            <Input id={`edit-cycle-name-${billingCycleId}`} name="name" defaultValue={name} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-title-template-${billingCycleId}`}>หัวข้อรายการเก็บเงิน</Label>
            <Input
              id={`edit-cycle-title-template-${billingCycleId}`}
              name="collectionTitleTemplate"
              defaultValue={collectionTitleTemplate}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-amount-${billingCycleId}`}>จำนวนเงินต่อคน (฿)</Label>
            <Input
              id={`edit-cycle-amount-${billingCycleId}`}
              name="amountBaht"
              type="number"
              step="0.01"
              min="0.01"
              defaultValue={satangToBaht(amountSatang)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`edit-cycle-interval-${billingCycleId}`}>ทุก ๆ (วัน)</Label>
              <Input
                id={`edit-cycle-interval-${billingCycleId}`}
                name="intervalDays"
                type="number"
                step="1"
                min="1"
                defaultValue={intervalDays}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`edit-cycle-due-in-days-${billingCycleId}`}>ครบกำหนดใน (วัน)</Label>
              <Input
                id={`edit-cycle-due-in-days-${billingCycleId}`}
                name="dueInDays"
                type="number"
                step="1"
                min="1"
                defaultValue={dueInDays}
                required
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-description-${billingCycleId}`}>คำอธิบาย/เหตุผล (ไม่บังคับ)</Label>
            <Textarea
              id={`edit-cycle-description-${billingCycleId}`}
              name="description"
              rows={2}
              defaultValue={description ?? ""}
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
