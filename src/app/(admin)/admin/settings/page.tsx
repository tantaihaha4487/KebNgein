import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";

export default async function AdminSettingsPage() {
  const settings = await getSettings();

  const initial: SettingsFormValues = {
    promptPayId: settings.promptPayId ?? "",
    emailTemplateSubject: settings.emailTemplateSubject ?? "",
    emailTemplateBody: settings.emailTemplateBody ?? "",
    includeAdminsInCollections: Boolean(settings.includeAdminsInCollections),
    adminSlipEmailsEnabled: Boolean(settings.adminSlipEmailsEnabled),
    emailSendingEnabled: Boolean(settings.emailSendingEnabled),
    ocrEnabled: Boolean(settings.ocrEnabled),
    autoCyclesEnabled: Boolean(settings.autoCyclesEnabled),
    defaultCycleSendTime: settings.defaultCycleSendTime ?? "08:00",
    appDisplayName: settings.appDisplayName ?? "KebNgein",
  };

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="text-xl font-semibold">ตั้งค่าระบบ</h1>
      <SettingsForm initial={initial} />
    </main>
  );
}
