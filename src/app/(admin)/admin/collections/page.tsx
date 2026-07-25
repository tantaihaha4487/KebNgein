import Link from "next/link";
import { CollectionStatusBadge } from "@/components/ui/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel } from "@/lib/db/models";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { CollectionStatus, CollectionType } from "@/lib/constants";

const TYPE_LABELS: Record<CollectionType, string> = {
  recurring: "รอบประจำ",
  urgent: "เร่งด่วน",
};

export default async function AdminCollectionsPage() {
  await dbConnect();
  const collections = await CollectionModel.find({}).sort({ createdAt: -1 }).lean();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-h2 text-foreground">รายการเก็บเงิน</h1>
        <Link href="/admin/collections/new" className={cn(buttonVariants())}>เรียกเงินด่วน</Link>
      </div>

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
                    <Link href={`/admin/collections/${collection._id}`} className="hover:underline">
                      {collection.title}
                    </Link>
                  </TableCell>
                  <TableCell>{TYPE_LABELS[collection.type as CollectionType]}</TableCell>
                  <TableCell>{formatBahtWithUnit(collection.amountPerMemberSatang)}</TableCell>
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
