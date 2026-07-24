import { UrgentCollectionForm } from "@/components/admin/urgent-collection-form";

export default function NewUrgentCollectionPage() {
  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="text-xl font-semibold">เรียกเงินด่วน</h1>
      <UrgentCollectionForm />
    </main>
  );
}
