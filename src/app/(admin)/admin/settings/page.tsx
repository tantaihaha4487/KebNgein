import { requireAdminPage } from "@/lib/auth/page-session";
import { SettingsForm, type SettingsFormValues } from "@/components/admin/settings-form";
import { getSettings } from "@/lib/settings/get-settings";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";
import { satangToBaht } from "@/lib/validation/amount";

export default async function AdminSettingsPage() {
  await requireAdminPage();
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
    // Undefined on a settings doc written before this field existed — treat as instant,
    // matching both the schema default and the behaviour that install has today.
    sendCycleNoticesInstantly: settings.sendCycleNoticesInstantly !== false,
    defaultCycleSendTime: settings.defaultCycleSendTime ?? DEFAULT_CYCLE_SEND_TIME,
    appDisplayName: settings.appDisplayName ?? "KebNgein",
    treasuryOpeningBalanceBaht: satangToBaht(settings.treasuryOpeningBalanceSatang ?? 0),
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">ตั้งค่าระบบ</h1>
      <SettingsForm initial={initial} />
    </main>
  );
}
