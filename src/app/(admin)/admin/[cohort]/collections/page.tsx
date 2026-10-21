import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CollectionStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { EmptyState } from "@/components/ui/empty-state";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditBillingCycleDialog } from "@/components/admin/edit-billing-cycle-dialog";
import { ToggleBillingCycleDialog } from "@/components/admin/toggle-billing-cycle-dialog";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel, CollectionModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { CollectionStatus, CollectionType } from "@/lib/constants";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { AdminDataTable } from "@/components/admin-ui/admin-data-table";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { CheckCircle2Icon, PauseCircleIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const TYPE_LABELS: Record<CollectionType, string> = {
  recurring: "รอบประจำ",
  urgent: "เร่งด่วน",
};

/** Recurring cycles and the collections they generate stay together, with active collection work first. */
export default async function AdminCollectionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ ran?: string; evaluated?: string; incomplete?: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  const cohortPath = `/admin/${cohortCode}`;
  const { ran, evaluated, incomplete } = await searchParams;

  await dbConnect();
  const [collections, cycles, settings] = await Promise.all([
    CollectionModel.find({ groupId }).sort({ createdAt: -1 }).lean(),
    BillingCycleModel.find({ groupId }).sort({ createdAt: -1 }).lean(),
    getSettings(),
  ]);

  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="รายการเก็บเงิน"
        description={`เฉพาะรุ่น ${cohort.cohortCode} · รายการเก็บเงินและรอบประจำ`}
        actions={cohort.status === "active" ? (
          <Link href={`${cohortPath}/collections/new`} className={cn(buttonVariants())}>สร้างรายการเก็บเงิน</Link>
        ) : undefined}
      />

      {ran !== undefined && (
        Number(incomplete ?? 0) > 0 ? (
          <Alert role="alert" className="border-warning/40 bg-warning/[0.08]">
            <TriangleAlertIcon className="text-warning-foreground" aria-hidden />
            <div className="flex min-w-0 flex-col gap-1">
              <AlertTitle className="text-warning-foreground">สร้างรายการได้บางส่วน</AlertTitle>
              <AlertDescription>
                ตรวจสอบ {evaluated} รอบที่ครบกำหนด สร้างรายการเก็บเงินใหม่ {ran} รายการ
                <span className="mt-1 block text-warning-foreground">ยังสร้างไม่ครบ {incomplete} รอบ ระบบจะทำต่อในการรันครั้งถัดไป</span>
              </AlertDescription>
            </div>
          </Alert>
        ) : (
          <Alert role="status" className="border-success/30 bg-success/[0.08]">
            <CheckCircle2Icon className="text-success-foreground" aria-hidden />
            <AlertDescription className="text-success-foreground">
              ตรวจสอบ {evaluated} รอบที่ครบกำหนด สร้างรายการเก็บเงินใหม่ {ran} รายการ
            </AlertDescription>
          </Alert>
        )
      )}

      <DataPanel
        title="รายการทั้งหมด"
        count={collections.length}
        description="รายการเก็บเงินทั้งจากรอบประจำและรายการเร่งด่วน"
      >
        {collections.length === 0 ? (
          <EmptyState icon={PauseCircleIcon} title="ยังไม่มีรายการเก็บเงิน" description="รายการที่สร้างให้รุ่นนี้จะแสดงที่นี่" />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <AdminDataTable label="ตารางรายการเก็บเงิน">
                <TableHeader>
                  <TableRow>
                    <TableHead>หัวข้อ</TableHead>
                    <TableHead>ประเภท</TableHead>
                    <TableHead className="text-right">จำนวนเงิน/คน</TableHead>
                    <TableHead className="text-right">สมาชิก</TableHead>
                    <TableHead>ครบกำหนด</TableHead>
                    <TableHead>สถานะ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {collections.map((collection) => (
                    <TableRow key={String(collection._id)}>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`${cohortPath}/collections/${collection._id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                            {collection.title}
                          </Link>
                          {collection.batchId && <Badge variant="outline">ข้ามรุ่น</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>{TYPE_LABELS[collection.type as CollectionType]}</TableCell>
                      <TableCell className="text-right"><MoneyAmount satang={collection.amountPerMemberSatang} /></TableCell>
                      <TableCell className="text-right">
                        <span className="inline-flex items-baseline justify-end">
                          <span className="font-money">{collection.memberSnapshot.length.toLocaleString("th-TH")}</span>
                          {" "}<span className="text-body-sm">คน</span>
                        </span>
                      </TableCell>
                      <TableCell>{formatDateTime(collection.dueDate)}</TableCell>
                      <TableCell><CollectionStatusBadge status={collection.status as CollectionStatus} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </AdminDataTable>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {collections.map((collection) => (
                <RowCard
                  key={String(collection._id)}
                  href={`${cohortPath}/collections/${collection._id}`}
                  title={<span className="inline-flex flex-wrap items-center gap-2">{collection.title}{collection.batchId && <Badge variant="outline">ข้ามรุ่น</Badge>}</span>}
                  subtitle={`${TYPE_LABELS[collection.type as CollectionType]} · ครบกำหนด ${formatDateTime(collection.dueDate)} · ${collection.memberSnapshot.length} คน`}
                  status={<CollectionStatusBadge status={collection.status as CollectionStatus} />}
                  amount={<MoneyAmount satang={collection.amountPerMemberSatang} />}
                />
              ))}
            </RowCardList>
          </>
        )}
      </DataPanel>

      <DataPanel
        id="billing-cycles"
        title="รอบเก็บเงินทั้งหมด"
        count={cycles.length}
        description="ระบบจะสร้างรายการอัตโนมัติเมื่อถึงรอบถัดไป ผ่าน Cron หรือปุ่มรันด้วยตนเอง"
        actions={cohort.status === "active" ? (
          <form action={`/api/admin/${cohortCode}/billing-cycles/run-due`} method="POST">
            <Button type="submit" variant="outline">รันรอบที่ครบกำหนดตอนนี้</Button>
          </form>
        ) : undefined}
      >
        {cycles.length === 0 ? (
          <EmptyState icon={PauseCircleIcon} title="ยังไม่มีรอบเก็บเงินประจำ" description="สร้างรอบประจำจากหน้าสร้างรายการเก็บเงินได้" />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <AdminDataTable label="ตารางรอบเก็บเงินประจำ">
                <TableHeader>
                  <TableRow>
                    <TableHead>ชื่อรอบ</TableHead>
                    <TableHead className="text-right">จำนวนเงิน/คน</TableHead>
                    <TableHead className="text-right">ทุก (วัน)</TableHead>
                    <TableHead>รอบถัดไป</TableHead>
                    <TableHead>รันล่าสุด</TableHead>
                    <TableHead>สถานะ</TableHead>
                    <TableHead className="text-right">การดำเนินการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cycles.map((cycle) => (
                    <TableRow key={String(cycle._id)}>
                      <TableCell>
                        <div className="font-medium">{cycle.name}</div>
                        {cycle.description && <p className="text-caption text-subtle-foreground">{cycle.description}</p>}
                      </TableCell>
                      <TableCell className="text-right"><MoneyAmount satang={cycle.amountSatang} /></TableCell>
                      <TableCell className="text-right font-money">{cycle.intervalDays}</TableCell>
                      <TableCell>{formatDateTime(cycle.nextRunAt)}</TableCell>
                      <TableCell>{cycle.lastRunAt ? formatDateTime(cycle.lastRunAt) : "—"}</TableCell>
                      <TableCell>
                        <Badge variant={cycle.active ? "default" : "secondary"}>
                          {cycle.active ? <CheckCircle2Icon aria-hidden /> : <PauseCircleIcon aria-hidden />}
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
              </AdminDataTable>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {cycles.map((cycle) => (
                <RowCard
                  key={String(cycle._id)}
                  title={cycle.name}
                  subtitle={`${cycle.intervalDays} วัน · รอบถัดไป ${formatDateTime(cycle.nextRunAt)}${cycle.lastRunAt ? ` · รันล่าสุด ${formatDateTime(cycle.lastRunAt)}` : ""}`}
                  status={(
                    <Badge variant={cycle.active ? "default" : "secondary"}>
                      {cycle.active ? <CheckCircle2Icon aria-hidden /> : <PauseCircleIcon aria-hidden />}
                      {cycle.active ? "ใช้งานอยู่" : "หยุดชั่วคราว"}
                    </Badge>
                  )}
                  amount={<MoneyAmount satang={cycle.amountSatang} />}
                >
                  <div className="grid grid-cols-2 gap-2">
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
                </RowCard>
              ))}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}
