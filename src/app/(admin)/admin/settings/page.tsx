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
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">ตั้งค่าระบบ</h1>
      <SettingsForm initial={initial} />
    </main>
  );
}
