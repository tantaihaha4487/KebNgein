import { productMessages } from "@/i18n/messages/th/common/product";
import { adminAdminSystemSettingsPageMessages as messages } from "@/i18n/messages/th/admin/app";
import { NotificationJobModel } from "@/lib/db/models";
import { NotificationStatusBadge } from "@/components/ui/status-badge";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { formatDateTime } from "@/lib/format-date";
import { systemSlipVerificationSettingsMessages, systemSystemSettingsFormMessages } from "@/i18n/messages/th/admin/system";

import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AcademicYearManager } from "@/components/system/academic-year-manager";
import { SlipVerificationSettings } from "@/components/system/slip-verification-settings";
import { SystemPaymentChannelsForm } from "@/components/system/system-payment-channels-form";
import { getCentralPaymentChannels } from "@/lib/payment-destination/server";
import { SystemSettingsForm } from "@/components/system/system-settings-form";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { getSettings } from "@/lib/settings/get-settings";
import { toPublicSlipVerificationSettings } from "@/lib/slip-verification/settings-helpers";

export default async function SystemSettingsPage() {
  await requireSuperAdminPage();
  const [settings, centralPaymentChannels] = await Promise.all([getSettings(), getCentralPaymentChannels()]);
  const slipVerificationInitial = toPublicSlipVerificationSettings(settings);
  const reviews = settings.studentReviewEmailsEnabled && settings.emailSendingEnabled
    ? await NotificationJobModel.find({ type: "student_review", groupId: null })
        .select("recipientEmail createdAt status").sort({ createdAt: -1 }).limit(10).lean()
    : [];
  return <AdminPage width="form">
    <AdminPageHeader scope={{ kind: "system" }} title={messages.title} description={messages.description} />
    <section id="academic-year" aria-labelledby="academic-year-heading" className="flex scroll-mt-24 flex-col gap-4">
      <h2 id="academic-year-heading" className="font-heading text-h3 text-foreground">{messages.copy}</h2>
      <AcademicYearManager currentYear={settings.currentAcademicYear} />
    </section>
    <section id="payment-channels" aria-labelledby="payment-channels-heading" className="scroll-mt-24">
      <SystemPaymentChannelsForm initial={centralPaymentChannels} />
    </section>
    <section id="slip-verification" aria-label={systemSlipVerificationSettingsMessages.sectionTitle} className="scroll-mt-24">
      <SlipVerificationSettings initial={slipVerificationInitial} />
    </section>
    <SystemSettingsForm initial={{
      studentReviewEmailsEnabled: settings.studentReviewEmailsEnabled === true,
      emailSendingEnabled: settings.emailSendingEnabled,
      ocrEnabled: settings.ocrEnabled,
      automaticCyclesEnabled: settings.automaticCyclesEnabled,
      billRetroactivelyOnMemberLink: settings.billRetroactivelyOnMemberLink === true,
      appDisplayName: settings.appDisplayName ?? productMessages.shortName,
      supportContact: settings.supportContact ?? "",
    }}>
      {reviews.length > 0 && (
        <DataPanel title={systemSystemSettingsFormMessages.reviewHistory}>
          <ul className="divide-y divide-border">
            {reviews.map((job) => (
              <li key={String(job._id)} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
                <div className="min-w-0 text-body-sm break-all">
                  {job.recipientEmail}
                  <p className="text-caption text-subtle-foreground">{formatDateTime(job.createdAt)}</p>
                </div>
                <NotificationStatusBadge status={job.status} />
              </li>
            ))}
          </ul>
        </DataPanel>
      )}
    </SystemSettingsForm>
  </AdminPage>;
}
