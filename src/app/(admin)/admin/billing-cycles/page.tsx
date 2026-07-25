import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddBillingCycleDialog } from "@/components/admin/add-billing-cycle-dialog";
import { EditBillingCycleDialog } from "@/components/admin/edit-billing-cycle-dialog";
import { ToggleBillingCycleDialog } from "@/components/admin/toggle-billing-cycle-dialog";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";

const ERROR_MESSAGES: Record<string, string> = {
  "missing-name": "กรุณาระบุชื่อรอบ",
  "missing-title-template": "กรุณาระบุหัวข้อรายการเก็บเงิน",
  "invalid-amount": "จำนวนเงินไม่ถูกต้อง",
  "invalid-interval": "ระยะเวลารอบต้องเป็นจำนวนเต็มตั้งแต่ 1 วันขึ้นไป",
  "invalid-due-in-days": "จำนวนวันครบกำหนดต้องเป็นจำนวนเต็มตั้งแต่ 1 วันขึ้นไป",
  "invalid-start-date": "วันที่เริ่มรอบไม่ถูกต้อง",
  "not-found": "ไม่พบรอบเก็บเงินนี้",
};

export default async function AdminBillingCyclesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ran?: string; evaluated?: string }>;
}) {
  const { error, ran, evaluated } = await searchParams;

  await dbConnect();
  const cycles = await BillingCycleModel.find({}).sort({ createdAt: -1 }).lean();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-h2 text-foreground">รอบเก็บเงินประจำ</h1>
        <div className="flex gap-2">
          <form action="/api/admin/billing-cycles/run-due" method="POST">
            <Button type="submit" variant="outline">
              รันรอบที่ครบกำหนดตอนนี้
            </Button>
          </form>
          <AddBillingCycleDialog />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}
      {ran !== undefined && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
          ตรวจสอบ {evaluated} รอบที่ครบกำหนด สร้างรายการเก็บเงินใหม่ {ran} รายการ
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>รอบเก็บเงินทั้งหมด ({cycles.length})</CardTitle>
          <CardDescription>ระบบจะสร้างรายการเก็บเงินอัตโนมัติเมื่อถึงกำหนดรอบถัดไป ผ่าน Cron หรือปุ่มรันด้วยตนเอง</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ชื่อรอบ</TableHead>
                <TableHead>จำนวนเงิน/คน</TableHead>
                <TableHead>ทุก (วัน)</TableHead>
                <TableHead>รอบถัดไป</TableHead>
                <TableHead>รันล่าสุด</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cycles.map((cycle) => (
                <TableRow key={String(cycle._id)}>
                  <TableCell>{cycle.name}</TableCell>
                  <TableCell>{formatBahtWithUnit(cycle.amountSatang)}</TableCell>
                  <TableCell>{cycle.intervalDays}</TableCell>
                  <TableCell>{formatDateTime(cycle.nextRunAt)}</TableCell>
                  <TableCell>{cycle.lastRunAt ? formatDateTime(cycle.lastRunAt) : "-"}</TableCell>
                  <TableCell>
                    <Badge variant={cycle.active ? "default" : "secondary"}>
                      {cycle.active ? "ใช้งานอยู่" : "หยุดชั่วคราว"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <EditBillingCycleDialog
                        billingCycleId={String(cycle._id)}
                        name={cycle.name}
                        collectionTitleTemplate={cycle.collectionTitleTemplate}
                        amountSatang={cycle.amountSatang}
                        intervalDays={cycle.intervalDays}
                        dueInDays={cycle.dueInDays}
                        description={cycle.description ?? null}
                      />
                      <ToggleBillingCycleDialog
                        billingCycleId={String(cycle._id)}
                        name={cycle.name}
                        active={cycle.active}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
