import Link from "next/link";
import type { Session } from "next-auth";
import { redirect, notFound } from "next/navigation";
import { ArrowRightIcon, Layers3Icon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { AuthorizationError, requireAnyAdmin } from "@/lib/auth/session";
import { formatCohortLabel, getCohortById, listCohorts } from "@/lib/cohorts";
import { getSettings } from "@/lib/settings/get-settings";
import { cn } from "@/lib/utils";

export default async function AdminOverviewPage() {
  await requireActiveMemberPage();

  let admin: Session["user"];
  try {
    admin = await requireAnyAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) redirect("/dashboard");
    throw error;
  }

  if (!admin.isSuperAdmin) {
    if (!admin.groupId) notFound();
    const cohort = await getCohortById(admin.groupId);
    if (!cohort) notFound();
    redirect(`/admin/${cohort.cohortCode}`);
  }

  const [cohorts, settings] = await Promise.all([
    listCohorts({ includeArchived: true }),
    getSettings(),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-h2 text-foreground">ภาพรวมทุกรุ่น</h1>
        <p className="text-body-sm text-subtle-foreground">เลือกรุ่นเพื่อเปิดแดชบอร์ดและจัดการงานของรุ่นนั้น</p>
      </div>

      {cohorts.length === 0 ? (
        <EmptyState
          icon={Layers3Icon}
          title="ยังไม่มีรุ่นเรียน"
          description="สร้างรุ่นแรกก่อน แล้วจึงเริ่มจัดการสมาชิกและรายการเก็บเงิน"
          action={(
            <Link href="/admin/system/cohorts" className={cn(buttonVariants())}>
              จัดการรุ่น <ArrowRightIcon aria-hidden />
            </Link>
          )}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cohorts.map((cohort) => (
            <Link
              key={cohort.cohortCode}
              href={`/admin/${cohort.cohortCode}`}
              className="group rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
            >
              <Card className="h-full transition-colors group-hover:border-primary">
                <CardContent className="flex min-h-20 items-center justify-between gap-3 p-4">
                  <span className="font-heading text-h4 text-foreground">
                    {formatCohortLabel(cohort, settings.currentAcademicYear)}
                  </span>
                  <ArrowRightIcon className="size-5 shrink-0 text-subtle-foreground" aria-hidden />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
