import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_DUE_IN_DAYS, TIMEZONE } from "@/lib/constants";

/**
 * The recurring half of `/admin/{cohort}/collections/new`. Deliberately a plain
 * `<form method="POST">` server component — it needs no preview step, so it needs no client
 * JS; `/api/admin/{cohort}/billing-cycles` redirects back here with `?error=` on failure, which
 * `FormFeedbackToast` turns into a toast.
 */
export function BillingCycleForm({ cohortCode }: { cohortCode: string }) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const today = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>สร้างรอบเก็บเงินประจำ</CardTitle>
        <CardDescription>ระบบจะสร้างรายการเก็บเงินอัตโนมัติตามรอบที่กำหนด</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={`/api/admin/${cohortCode}/billing-cycles`} method="POST" className="flex flex-col gap-4">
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
            <Label htmlFor="cycle-amount">จำนวนเงินต่อคน (฿)</Label>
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
          <div className="flex flex-col gap-2 [&>p]:rounded-md [&>p]:bg-secondary/60 [&>p]:px-3 [&>p]:py-2 [&>p]:text-body-sm [&>p]:font-medium [&>p]:text-foreground">
            <Label htmlFor="cycle-start-date">วันที่เริ่มรอบแรก</Label>
            <DateInput id="cycle-start-date" name="startDate" defaultValue={today} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cycle-description">คำอธิบาย/เหตุผล (ไม่บังคับ)</Label>
            <Textarea id="cycle-description" name="description" rows={2} />
          </div>
          <Button type="submit">สร้างรอบเก็บเงิน</Button>
        </form>
      </CardContent>
    </Card>
  );
}
