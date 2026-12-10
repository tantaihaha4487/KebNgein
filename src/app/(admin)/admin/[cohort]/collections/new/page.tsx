import { adminAdminCohortCollectionsNewPageMessages as messages } from "@/i18n/messages/th/admin/app";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { RepeatIcon, ZapIcon } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BillingCycleForm } from "@/components/admin/billing-cycle-form";
import { UrgentCollectionForm } from "@/components/admin/urgent-collection-form";
import { getCohortSettings } from "@/lib/cohorts";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { getPaymentDestinationOptions } from "@/lib/payment-destination/server";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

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
  const { cohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  const [{ type }, appSettings, cohortSettings, eligibleMembers, paymentDestinationOptions] = await Promise.all([
    searchParams,
    getSettings(),
    cohort.status === "active" ? getCohortSettings(cohort._id) : Promise.resolve(null),
    cohort.status === "active" ? getEligibleMembers(groupId) : Promise.resolve([]),
    cohort.status === "active" ? getPaymentDestinationOptions(groupId) : Promise.resolve([]),
  ]);
  const defaultTab = type === "recurring" ? "recurring" : "urgent";
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, appSettings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage width="form">
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: messages.label }] : undefined}
        title={messages.createTitle}
      />

      {cohort.status === "active" && (
        <>
          {/* This choice decides which of two quite different things the admin is about to do, so
          it is sized like a decision rather than like a filter: full width, 48px tall, and a
          solid primary fill on the active side. The stock `TabsList` height is a
          `group-data-horizontal` variant, hence the `!` to override it. */}
          <Tabs defaultValue={defaultTab}>
            <TabsList variant="line" className="w-full gap-1 border-b border-border p-0">
              <TabsTrigger
                value="urgent"
                className="min-h-11 gap-2 rounded-none text-body data-active:bg-transparent data-active:text-foreground"
              >
                <ZapIcon className="size-5" aria-hidden />{messages.copy}</TabsTrigger>
              <TabsTrigger
                value="recurring"
                className="min-h-11 gap-2 rounded-none text-body data-active:bg-transparent data-active:text-foreground"
              >
                <RepeatIcon className="size-5" aria-hidden />{messages.pending}</TabsTrigger>
            </TabsList>
            <TabsContent value="urgent">
              <UrgentCollectionForm
                cohortCode={cohortCode}
                defaultUrgentDueBehavior={cohortSettings?.defaultUrgentDueBehavior === "tomorrow" ? "tomorrow" : "today"}
                expectedMemberCount={eligibleMembers.length}
                paymentDestinationOptions={paymentDestinationOptions}
              />
            </TabsContent>
            <TabsContent value="recurring">
              <BillingCycleForm cohortCode={cohortCode} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </AdminPage>
  );
}
