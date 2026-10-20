import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustBalanceDialog } from "@/components/admin/adjust-balance-dialog";
import { RecomputeBalanceDialog } from "@/components/admin/recompute-balance-dialog";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import type { BalanceSourceType } from "@/lib/constants";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-amount": "กรุณากรอกจำนวนเงินที่ไม่เป็นศูนย์",
  "reason-required": "กรุณาระบุเหตุผล",
  "not-active": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะใช้งานอยู่",
  "no-student-record": "ผู้ใช้นี้ยังไม่ได้เชื่อมรหัสนักศึกษา จึงไม่มียอดคงเหลือให้ปรับ",
  "invalid-member": "ไม่พบสมาชิกที่ใช้งานอยู่",
};

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: "จ่ายเกิน",
  underpayment: "จ่ายขาด",
  credit_applied: "ใช้ยอดคงเหลือ",
  collection_cancelled: "คืนยอดจากรายการที่ยกเลิก",
  admin_adjustment: "แอดมินปรับยอด",
};

export default async function AdminMemberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string; userId: string }>;
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const { cohort: cohortCode, userId } = await params;
  const { cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const { error, success } = await searchParams;
  if (!mongoose.isValidObjectId(userId)) notFound();

  await dbConnect();
  const user = await UserModel.findOne({ _id: userId, groupId }).lean();
  if (!user) notFound();

  const ledgerEntries = await MemberBalanceLedgerModel.find({ userId, groupId }).sort({ createdAt: -1 }).limit(100).lean();
  const collectionIds = ledgerEntries.map((e) => e.collectionId).filter((id): id is NonNullable<typeof id> => !!id);
  const collections = await CollectionModel.find({ _id: { $in: collectionIds }, groupId }, { title: 1 }).lean();
  const collectionTitleById = new Map(collections.map((c) => [String(c._id), c.title]));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div>
        <h1 className="font-heading text-h2 text-foreground">{user.name}</h1>
        <p className="text-sm text-muted-foreground">{user.email}</p>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}
      {success === "balance-recomputed" && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
          คำนวณยอดคงเหลือจากประวัติเรียบร้อยแล้ว
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>ยอดคงเหลือปัจจุบัน</CardTitle>
          <CardDescription>ค่าบวกคือเครดิต ค่าลบคือยอดค้างชำระ</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <MoneyAmount satang={user.balanceSatang} className="text-h1 font-bold" />
          <div className="flex flex-wrap gap-2">
            <RecomputeBalanceDialog
              userId={String(user._id)}
              userName={user.name}
              cohortCode={cohortCode}
            />
            <AdjustBalanceDialog userId={String(user._id)} userName={user.name} cohortCode={cohortCode} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ประวัติยอดคงเหลือ ({ledgerEntries.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>วันที่</TableHead>
                <TableHead>ประเภท</TableHead>
                <TableHead>รายการที่เกี่ยวข้อง</TableHead>
                <TableHead>จำนวนที่เปลี่ยนแปลง</TableHead>
                <TableHead>ยอดคงเหลือหลังรายการ</TableHead>
                <TableHead>เหตุผล</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ledgerEntries.map((entry) => (
                <TableRow key={String(entry._id)}>
                  <TableCell>{formatDateTime(entry.createdAt)}</TableCell>
                  <TableCell>{SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}</TableCell>
                  <TableCell>
                    {entry.collectionId ? (collectionTitleById.get(String(entry.collectionId)) ?? "-") : "-"}
                  </TableCell>
                  <TableCell className={entry.amountDeltaSatang < 0 ? "text-destructive" : ""}>
                    <MoneyAmount satang={entry.amountDeltaSatang} showPlus />
                  </TableCell>
                  <TableCell><MoneyAmount satang={entry.balanceAfterSatang} /></TableCell>
                  <TableCell>{entry.reason ?? "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
