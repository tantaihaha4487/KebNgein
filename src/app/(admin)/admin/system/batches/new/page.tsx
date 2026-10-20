import Link from "next/link";
import { BatchCreateForm } from "@/components/batches/batch-create-form";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { listCohorts } from "@/lib/cohorts";
import { TIMEZONE } from "@/lib/constants";
import { getSettings } from "@/lib/settings/get-settings";

function todayInBangkok(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export default async function NewBatchPage() {
  await requireSuperAdminPage();
  const [cohorts, settings] = await Promise.all([listCohorts(), getSettings()]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-h2 text-foreground">สร้างรายการเก็บเงินข้ามรุ่น</h1>
        <p className="text-body-sm text-subtle-foreground">สร้างรายการเร่งด่วนหนึ่งชุด โดยแยกสมาชิกและยอดเงินตามแต่ละรุ่น</p>
      </div>

      {cohorts.length === 0 ? (
        <EmptyState
          title="ยังไม่มีรุ่นที่เปิดใช้งาน"
          description="เปิดใช้งานรุ่นก่อน แล้วจึงสร้างรายการเก็บเงินข้ามรุ่นได้"
          action={<Button nativeButton={false} render={<Link href="/admin/system/cohorts" />}>ไปจัดการรุ่น</Button>}
        />
      ) : (
        <BatchCreateForm
          initialDueDate={todayInBangkok()}
          cohorts={cohorts.map((cohort) => ({
            groupId: String(cohort._id),
            cohortCode: cohort.cohortCode,
            badge: <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />,
          }))}
        />
      )}
    </main>
  );
}
