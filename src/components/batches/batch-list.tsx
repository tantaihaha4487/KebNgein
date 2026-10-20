import Link from "next/link";
import { ArrowUpRightIcon, Layers3Icon, LockKeyholeIcon } from "lucide-react";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/format-date";

export type BatchListRow = {
  batchId: string;
  title: string;
  amountPerMemberSatang: number;
  dueDate: Date;
  createdAt: Date;
  createdBy: string;
  cohorts: Array<{
    groupId: string;
    cohortCode: string;
    nickname: string | null;
    status: "active" | "archived";
    collectionId: string | null;
  }>;
};

export function BatchList({ batches }: { batches: BatchListRow[]; currentAcademicYear: number }) {
  return (
    <DataPanel title="ชุดรายการ" count={batches.length} description="แต่ละชุดสร้างรายการเก็บเงินแยกในแต่ละรุ่น">
      {batches.length === 0 ? (
        <div className="px-4 pb-5 sm:px-6">
          <EmptyState
            icon={Layers3Icon}
            title="ยังไม่มีรายการข้ามรุ่น"
            description="รายการเก็บเงินที่สร้างพร้อมกันหลายรุ่นจะแสดงที่นี่"
            action={<Button nativeButton={false} render={<Link href="/admin/system/batches/new" />}>สร้างรายการข้ามรุ่น</Button>}
          />
        </div>
      ) : (
        <>
          <div className="hidden @2xl/page:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>รายการ</TableHead>
                  <TableHead className="text-right">จำนวนเงินต่อคน</TableHead>
                  <TableHead>ครบกำหนด</TableHead>
                  <TableHead>รุ่นและรายการเก็บเงิน</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((batch) => (
                  <TableRow key={batch.batchId}>
                    <TableCell className="min-w-56 whitespace-normal">
                      <p className="font-medium">{batch.title}</p>
                      <p className="mt-1 text-caption text-subtle-foreground">{batch.createdBy} · {formatDateTime(batch.createdAt)}</p>
                      <p className="mt-2 inline-flex items-center gap-1.5 text-caption text-subtle-foreground"><LockKeyholeIcon className="size-3.5" aria-hidden />แก้ไข/ยกเลิกได้เฉพาะ Super admin</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right"><MoneyAmount satang={batch.amountPerMemberSatang} /></TableCell>
                    <TableCell className="whitespace-nowrap text-body-sm"><time dateTime={batch.dueDate.toISOString()}>{formatDate(batch.dueDate)}</time></TableCell>
                    <TableCell className="min-w-64 whitespace-normal">
                      <CohortLinks cohorts={batch.cohorts} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <RowCardList className="@2xl/page:hidden">
            {batches.map((batch) => (
              <RowCard
                key={batch.batchId}
                title={batch.title}
                subtitle={<div className="flex flex-col gap-1"><span>{batch.createdBy}</span><time dateTime={batch.createdAt.toISOString()}>{formatDateTime(batch.createdAt)}</time></div>}
                amount={<MoneyAmount satang={batch.amountPerMemberSatang} />}
              >
                <div className="flex flex-col gap-3">
                  <p className="text-body-sm">ครบกำหนด <time className="font-medium" dateTime={batch.dueDate.toISOString()}>{formatDate(batch.dueDate)}</time></p>
                  <CohortLinks cohorts={batch.cohorts} />
                  <p className="inline-flex items-center gap-1.5 text-caption text-subtle-foreground"><LockKeyholeIcon className="size-3.5" aria-hidden />แก้ไข/ยกเลิกได้เฉพาะ Super admin</p>
                </div>
              </RowCard>
            ))}
          </RowCardList>
        </>
      )}
    </DataPanel>
  );
}

function CohortLinks({ cohorts }: { cohorts: BatchListRow["cohorts"] }) {
  return <div className="flex flex-wrap items-center gap-2">
    {cohorts.map((cohort) => cohort.collectionId ? (
      <Link
        key={cohort.groupId}
        href={`/admin/${cohort.cohortCode}/collections/${cohort.collectionId}`}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-auto min-h-11 whitespace-normal py-2")}
      >
        <CohortMonogram code={cohort.cohortCode} status={cohort.status} size="sm" />
        <span>รุ่น {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}</span>
        <ArrowUpRightIcon aria-hidden />
      </Link>
    ) : (
      <span key={cohort.groupId} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-caption text-subtle-foreground">
        <CohortMonogram code={cohort.cohortCode} status={cohort.status} size="sm" />รุ่น {cohort.cohortCode} · ยังไม่มีรายการเก็บเงิน
      </span>
    ))}
  </div>;
}
