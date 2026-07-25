import { UrgentCollectionForm } from "@/components/admin/urgent-collection-form";

export default function NewUrgentCollectionPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">เรียกเงินด่วน</h1>
      <UrgentCollectionForm />
    </main>
  );
}
