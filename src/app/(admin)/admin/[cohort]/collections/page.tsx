import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CollectionStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditBillingCycleDialog } from "@/components/admin/edit-billing-cycle-dialog";
import { ToggleBillingCycleDialog } from "@/components/admin/toggle-billing-cycle-dialog";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel, CollectionModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { CollectionStatus, CollectionType } from "@/lib/constants";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

const TYPE_LABELS: Record<CollectionType, string> = {
  recurring: "รอบประจำ",
  urgent: "เร่งด่วน",
};

/**
 * Recurring cycles and the collections they generate are cause and effect, so they live on
 * one page — rules on top (few rows, config-like), the collections they produced below.
 * `?error=` from the cycle dialogs is surfaced by `FormFeedbackToast` in the admin layout;
 * only the run-due result needs an inline banner, since it carries two counts.
 */
export default async function AdminCollectionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ ran?: string; evaluated?: string; incomplete?: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const cohortPath = `/admin/${cohortCode}`;
  const { ran, evaluated, incomplete } = await searchParams;

  await dbConnect();
  const [collections, cycles] = await Promise.all([
    CollectionModel.find({ groupId }).sort({ createdAt: -1 }).lean(),
    BillingCycleModel.find({ groupId }).sort({ createdAt: -1 }).lean(),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-h2 text-foreground">รายการเก็บเงิน</h1>
      {cohort.status === "active" && (
          <Link href={`${cohortPath}/collections/new`} className={cn(buttonVariants())}>สร้างรายการเก็บเงิน</Link>
        )}
      </div>

      {ran !== undefined && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
          ตรวจสอบ {evaluated} รอบที่ครบกำหนด สร้างรายการเก็บเงินใหม่ {ran} รายการ
          {Number(incomplete ?? 0) > 0 && (
            <p className="mt-1 text-warning-foreground">
              ยังสร้างไม่ครบ {incomplete} รอบ ระบบจะทำต่อในการรันครั้งถัดไป
            </p>
          )}
        </div>
      )}

      <Card>
        {/* `CardAction` puts the header on a [1fr_auto] grid, which on a phone squeezes the
            title column down to one word per line. Below `sm` the actions drop to their own
            full-width row instead. */}
        <CardHeader className="max-sm:grid-cols-1!">
          <CardTitle>รอบเก็บเงินทั้งหมด ({cycles.length})</CardTitle>
          <CardDescription>ระบบจะสร้างรายการเก็บเงินอัตโนมัติเมื่อถึงกำหนดรอบถัดไป ผ่าน Cron หรือปุ่มรันด้วยตนเอง</CardDescription>
          {cohort.status === "active" && (
            <CardAction className="flex flex-wrap gap-2 max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-3 max-sm:mt-1 max-sm:justify-self-start">
              <form action={`/api/admin/${cohortCode}/billing-cycles/run-due`} method="POST">
                <Button type="submit" variant="outline">
                  รันรอบที่ครบกำหนดตอนนี้
                </Button>
              </form>
            </CardAction>
          )}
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
                  <TableCell><MoneyAmount satang={cycle.amountSatang} /></TableCell>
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
                        cohortCode={cohortCode}
                        name={cycle.name}
                        collectionTitleTemplate={cycle.collectionTitleTemplate}
                        amountSatang={cycle.amountSatang}
                        intervalDays={cycle.intervalDays}
                        dueInDays={cycle.dueInDays}
                        description={cycle.description ?? null}
                      />
                      {cohort.status === "active" && (
                        <ToggleBillingCycleDialog
                          billingCycleId={String(cycle._id)}
                          cohortCode={cohortCode}
                          name={cycle.name}
                          active={cycle.active}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>รายการทั้งหมด ({collections.length})</CardTitle>
          <CardDescription>รายการเก็บเงินทั้งจากรอบประจำและรายการเร่งด่วน</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>หัวข้อ</TableHead>
                <TableHead>ประเภท</TableHead>
                <TableHead>จำนวนเงิน/คน</TableHead>
                <TableHead>สมาชิก</TableHead>
                <TableHead>ครบกำหนด</TableHead>
                <TableHead>สถานะ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {collections.map((collection) => (
                <TableRow key={String(collection._id)} className="cursor-pointer">
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${cohortPath}/collections/${collection._id}`} className="hover:underline">
                        {collection.title}
                      </Link>
                      {collection.batchId && <Badge variant="outline">ข้ามรุ่น</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>{TYPE_LABELS[collection.type as CollectionType]}</TableCell>
                  <TableCell><MoneyAmount satang={collection.amountPerMemberSatang} /></TableCell>
                  <TableCell>{collection.memberSnapshot.length} คน</TableCell>
                  <TableCell>{formatDateTime(collection.dueDate)}</TableCell>
                  <TableCell>
                    <CollectionStatusBadge status={collection.status as CollectionStatus} />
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
