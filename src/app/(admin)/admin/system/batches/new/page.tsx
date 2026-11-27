import type { Metadata } from "next";
import Link from "next/link";
import { BatchCreateForm } from "@/components/batches/batch-create-form";
import { CohortName } from "@/components/admin-ui/cohort-name";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { listCohorts } from "@/lib/cohorts";
import { TIMEZONE } from "@/lib/constants";
import { getSettings } from "@/lib/settings/get-settings";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";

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

export const metadata: Metadata = {
  title: "สร้างรายการเก็บเงินข้ามรุ่น",
};

export default async function NewBatchPage() {
  await requireSuperAdminPage();
  const [cohorts, settings] = await Promise.all([listCohorts(), getSettings()]);

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        crumbs={[{ href: "/admin/system/batches", label: "รายการข้ามรุ่น" }]}
        title="สร้างรายการเก็บเงินข้ามรุ่น"
      />

      {cohorts.length === 0 ? (
        <EmptyState
          title="ยังไม่มีรุ่นที่เปิดใช้งาน"
          description="เปิดรุ่นก่อนสร้างรายการข้ามรุ่น"
          action={<Button nativeButton={false} render={<Link href="/admin/system/cohorts" />}>ไปจัดการรุ่น</Button>}
        />
      ) : (
        <BatchCreateForm
          initialDueDate={todayInBangkok()}
          cohorts={cohorts.map((cohort) => ({
            groupId: String(cohort._id),
            cohortCode: cohort.cohortCode,
            badge: <CohortName cohort={cohort} currentAcademicYear={settings.currentAcademicYear} showMonogram={false} />,
          }))}
        />
      )}
    </AdminPage>
  );
}
