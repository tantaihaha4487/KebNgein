import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { RepeatIcon, ZapIcon } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BillingCycleForm } from "@/components/admin/billing-cycle-form";
import { UrgentCollectionForm } from "@/components/admin/urgent-collection-form";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { ArchiveIcon } from "lucide-react";
import { getCohortSettings } from "@/lib/cohorts";

/**
 * The single place a collection gets created. The two ways of creating one — bill everyone
 * once, now, or set up a rule that bills them on a schedule — are the same decision made at
 * two different times, so they share one page instead of a page and a dialog on another page.
 *
 * `?type=recurring` deep-links the second tab, which is how the billing-cycle API redirects
 * back here on a validation error without dropping the admin on the urgent form.
 */
export default async function NewCollectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort } = await requireCohortAdminPage(cohortCode);
  const cohortSettings = cohort.status === "active" ? await getCohortSettings(cohort._id) : null;
  const { type } = await searchParams;
  const defaultTab = type === "recurring" ? "recurring" : "urgent";

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <h1 className="font-heading text-h2 text-foreground">สร้างรายการเก็บเงิน</h1>

      {cohort.status === "archived" ? (
        <EmptyState icon={ArchiveIcon} title="รุ่นนี้ปิดการใช้งานแล้ว" description="เปิดใช้งานรุ่นก่อน จึงจะสร้างรายการเก็บเงินใหม่ได้" />
      ) : (
        <>
          {/* This choice decides which of two quite different things the admin is about to do, so
          it is sized like a decision rather than like a filter: full width, 48px tall, and a
          solid primary fill on the active side. The stock `TabsList` height is a
          `group-data-horizontal` variant, hence the `!` to override it. */}
          <Tabs defaultValue={defaultTab}>
            <TabsList className="h-12! w-full gap-1 p-1">
              <TabsTrigger
                value="urgent"
                className="h-full gap-2 text-body data-active:bg-primary data-active:text-primary-foreground"
              >
                <ZapIcon className="size-5" aria-hidden />
                เรียกเงินด่วน
              </TabsTrigger>
              <TabsTrigger
                value="recurring"
                className="h-full gap-2 text-body data-active:bg-primary data-active:text-primary-foreground"
              >
                <RepeatIcon className="size-5" aria-hidden />
                รอบเก็บเงินประจำ
              </TabsTrigger>
            </TabsList>
            <TabsContent value="urgent">
              <UrgentCollectionForm
                cohortCode={cohortCode}
                defaultUrgentDueBehavior={cohortSettings?.defaultUrgentDueBehavior === "tomorrow" ? "tomorrow" : "today"}
              />
            </TabsContent>
            <TabsContent value="recurring">
              <BillingCycleForm cohortCode={cohortCode} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </main>
  );
}
