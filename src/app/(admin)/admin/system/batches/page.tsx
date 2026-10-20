import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BatchList, type BatchListRow } from "@/components/batches/batch-list";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, CollectionBatchModel, CollectionModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";

export default async function BatchesPage() {
  await requireSuperAdminPage();
  await dbConnect();

  const [batchDocuments, settings] = await Promise.all([
    CollectionBatchModel.find({}).sort({ createdAt: -1 }).lean(),
    getSettings(),
  ]);
  const batchIds = batchDocuments.map((batch) => batch._id);
  const groupIds = [...new Set(batchDocuments.flatMap((batch) => batch.groupIds.map(String)))];
  const creatorIds = [...new Set(batchDocuments.map((batch) => String(batch.createdBy)))];
  const [cohorts, collections, creators] = await Promise.all([
    groupIds.length ? CohortGroupModel.find({ _id: { $in: groupIds } }).lean() : [],
    batchIds.length ? CollectionModel.find({ batchId: { $in: batchIds } }).select("_id batchId groupId").lean() : [],
    creatorIds.length ? UserModel.find({ _id: { $in: creatorIds } }).select("_id name email").lean() : [],
  ]);
  const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
  const collectionByBatchAndGroup = new Map(
    collections.map((collection) => [`${collection.batchId}:${collection.groupId}`, String(collection._id)])
  );
  const creatorById = new Map(creators.map((creator) => [String(creator._id), creator]));

  const batches: BatchListRow[] = batchDocuments.map((batch) => {
    const creator = creatorById.get(String(batch.createdBy));
    return {
      batchId: String(batch._id),
      title: batch.title,
      amountPerMemberSatang: batch.amountPerMemberSatang,
      dueDate: batch.dueDate,
      createdAt: batch.createdAt,
      createdBy: creator?.name || creator?.email || "ไม่พบข้อมูลผู้สร้าง",
      cohorts: batch.groupIds.map((groupId) => {
        const id = String(groupId);
        const cohort = cohortById.get(id);
        return {
          groupId: id,
          cohortCode: cohort?.cohortCode ?? "ไม่ทราบรุ่น",
          nickname: cohort?.nickname ?? null,
          status: cohort?.status ?? "archived",
          collectionId: collectionByBatchAndGroup.get(`${batch._id}:${id}`) ?? null,
        };
      }),
    };
  });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-h2 text-foreground">รายการเก็บเงินข้ามรุ่น</h1>
          <p className="text-body-sm text-subtle-foreground">ดูชุดรายการที่สร้างให้หลายรุ่น พร้อมเปิดรายการของแต่ละรุ่น</p>
        </div>
        <Button nativeButton={false} render={<Link href="/admin/system/batches/new" />}>สร้างรายการข้ามรุ่น</Button>
      </div>
      <BatchList batches={batches} currentAcademicYear={settings.currentAcademicYear} />
    </main>
  );
}
