"use client";

import { systemSystemSettingsFormMessages as messages } from "@/i18n/messages/th/admin/system";


import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCcwIcon } from "lucide-react";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { SettingRow } from "@/components/admin-ui/setting-row";
import { StickyActionBar } from "@/components/admin-ui/sticky-action-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SUPPORT_CONTACT_MAX_LENGTH, validateSupportContact } from "@/lib/settings/support-contact";

export type SystemSettingValues = {
  studentReviewEmailsEnabled: boolean;
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  automaticCyclesEnabled: boolean;
  billRetroactivelyOnMemberLink: boolean;
  appDisplayName: string;
  supportContact: string;
};

const fields: Array<{ key: keyof Pick<SystemSettingValues, "studentReviewEmailsEnabled" | "emailSendingEnabled" | "ocrEnabled" | "automaticCyclesEnabled" | "billRetroactivelyOnMemberLink">; label: string; description: string }> = [
  { key: "emailSendingEnabled", label: messages.label, description: messages.description },
  { key: "studentReviewEmailsEnabled", label: messages.reviewLabel, description: messages.reviewDescription },
  { key: "ocrEnabled", label: messages.label2, description: messages.description2 },
  { key: "automaticCyclesEnabled", label: messages.createLabel, description: messages.description3 },
  { key: "billRetroactivelyOnMemberLink", label: messages.retroactiveBillingLabel, description: messages.retroactiveBillingDescription },
];

export function SystemSettingsForm({ initial, children }: { initial: SystemSettingValues; children?: React.ReactNode }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [savedValues, setSavedValues] = useState(() => ({ ...initial, appDisplayName: initial.appDisplayName.trim(), supportContact: initial.supportContact.trim() }));
  const [saving, setSaving] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);
  const dirty = values.emailSendingEnabled !== savedValues.emailSendingEnabled
    || values.studentReviewEmailsEnabled !== savedValues.studentReviewEmailsEnabled
    || values.ocrEnabled !== savedValues.ocrEnabled
    || values.automaticCyclesEnabled !== savedValues.automaticCyclesEnabled
    || values.billRetroactivelyOnMemberLink !== savedValues.billRetroactivelyOnMemberLink
    || values.appDisplayName.trim() !== savedValues.appDisplayName
    || values.supportContact.trim() !== savedValues.supportContact;
  const contactError = validateSupportContact(values.supportContact);

  function change<K extends keyof SystemSettingValues>(key: K, value: SystemSettingValues[K]) {
    setShowSavedFeedback(false);
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/admin/system/settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? messages.saveError);
      const saved = { ...values, appDisplayName: values.appDisplayName.trim(), supportContact: values.supportContact.trim() };
      setValues(saved);
      setSavedValues(saved);
      setShowSavedFeedback(true);
      window.setTimeout(() => setShowSavedFeedback(false), 5000);
      toast.success(messages.successToast);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.saveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      <DataPanel title={messages.title}>
        {fields.map((field) => (
          <SettingRow
            key={field.key}
            label={field.label}
            description={field.key === "studentReviewEmailsEnabled"
              ? values.studentReviewEmailsEnabled && (values.emailSendingEnabled ? field.description : messages.reviewWarning)
              : field.description}
            control={
              <Switch
                checked={values[field.key]}
                onCheckedChange={(checked) => change(field.key, checked)}
                aria-label={field.label}
              />
            }
            className="border-t border-border first:border-t-0"
          />
        ))}
      </DataPanel>

      {values.studentReviewEmailsEnabled && values.emailSendingEnabled && children}

      <DataPanel title={messages.title2} description={messages.description4}>
        <SettingRow label={messages.label3} description={messages.description5} htmlFor="system-display-name" control={<Input id="system-display-name" value={values.appDisplayName} onChange={(event) => change("appDisplayName", event.target.value)} maxLength={60} />} layout="stacked" />
      </DataPanel>

      <DataPanel title={messages.title3} description={messages.description6}>
        <SettingRow
          label={messages.label4}
          description={messages.description7}
          htmlFor="system-support-contact"
          control={<div className="flex w-full flex-col gap-1.5">
            <Input
              id="system-support-contact"
              value={values.supportContact}
              onChange={(event) => change("supportContact", event.target.value)}
              maxLength={SUPPORT_CONTACT_MAX_LENGTH}
              aria-invalid={contactError ? true : undefined}
              aria-describedby={contactError ? "system-support-contact-error" : undefined}
              placeholder={messages.placeholder}
            />
            {contactError && <p id="system-support-contact-error" className="text-caption text-destructive">{contactError}</p>}
          </div>}
          layout="stacked"
        />
      </DataPanel>

      <StickyActionBar open={dirty || showSavedFeedback} label={messages.label5} anchor="bottom">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" aria-live="polite" className="text-body-sm font-medium">{dirty ? messages.text : messages.successToast}</p>
          {dirty && <div className="flex flex-col-reverse gap-2 sm:flex-row"><Button variant="ghost" disabled={saving} onClick={() => { setShowSavedFeedback(false); setValues(savedValues); }}><RotateCcwIcon aria-hidden />{messages.copy}</Button><Button disabled={saving || Boolean(contactError)} onClick={save}>{messages.save}</Button></div>}
        </div>
      </StickyActionBar>
    </div>
  );
}
