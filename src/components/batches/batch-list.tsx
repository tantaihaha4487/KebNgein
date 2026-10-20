import Link from "next/link";
import { ArrowUpRightIcon, Layers3Icon } from "lucide-react";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

export function BatchList({ batches, currentAcademicYear }: { batches: BatchListRow[]; currentAcademicYear: number }) {
  if (batches.length === 0) {
    return (
      <EmptyState
        icon={Layers3Icon}
        title="ยังไม่มีรายการข้ามรุ่น"
        description="รายการเก็บเงินที่สร้างพร้อมกันหลายรุ่นจะแสดงที่นี่"
        action={(
          <Button nativeButton={false} render={<Link href="/admin/system/batches/new" />}>สร้างรายการข้ามรุ่น</Button>
        )}
      />
    );
  }

  return (
    <Card>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>รายการ</TableHead>
              <TableHead>จำนวนเงินต่อคน</TableHead>
              <TableHead>ครบกำหนด</TableHead>
              <TableHead>รุ่นและรายการเก็บเงิน</TableHead>
              <TableHead>ผู้สร้าง / วันที่สร้าง</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.map((batch) => (
              <TableRow key={batch.batchId}>
                <TableCell className="min-w-48 whitespace-normal font-medium">{batch.title}</TableCell>
                <TableCell><MoneyAmount satang={batch.amountPerMemberSatang} /></TableCell>
                <TableCell>
                  <time dateTime={batch.dueDate.toISOString()}>{formatDate(batch.dueDate)}</time>
                </TableCell>
                <TableCell className="min-w-64 whitespace-normal">
                  <div className="flex flex-col gap-2">
                    {batch.cohorts.map((cohort) => (
                      <div key={cohort.groupId} className="flex flex-wrap items-center gap-2">
                        <CohortBadge cohort={cohort} currentAcademicYear={currentAcademicYear} />
                        {cohort.collectionId ? (
                          <Button nativeButton={false}
                            variant="outline"
                            size="sm"
                            render={<Link href={`/admin/${cohort.cohortCode}/collections/${cohort.collectionId}`} />}
                          >
                            เปิดรายการ <ArrowUpRightIcon aria-hidden />
                          </Button>
                        ) : (
                          <span className="text-caption text-subtle-foreground">ยังไม่มีรายการเก็บเงิน</span>
                        )}
                      </div>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="min-w-44 whitespace-normal">
                  <p>{batch.createdBy}</p>
                  <time dateTime={batch.createdAt.toISOString()} className="text-caption text-subtle-foreground">
                    {formatDateTime(batch.createdAt)}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
