"use client";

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
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  automaticCyclesEnabled: boolean;
  appDisplayName: string;
  supportContact: string;
};

const fields: Array<{ key: keyof Pick<SystemSettingValues, "emailSendingEnabled" | "ocrEnabled" | "automaticCyclesEnabled">; label: string; description: string }> = [
  { key: "emailSendingEnabled", label: "เปิดการส่งอีเมล", description: "อนุญาตให้คิวแจ้งเตือนส่งอีเมลถึงสมาชิก" },
  { key: "ocrEnabled", label: "เปิดอ่านข้อความจากสลิป", description: "ข้อมูลที่อ่านได้ช่วยตรวจสอบ ยอดจริงยึดตามยอดที่สมาชิกแจ้ง" },
  { key: "automaticCyclesEnabled", label: "สร้างรอบเก็บเงินอัตโนมัติ", description: "อนุญาตให้ระบบทำงานตามรอบเก็บเงินที่ตั้งไว้ของแต่ละรุ่น" },
];

export function SystemSettingsForm({ initial }: { initial: SystemSettingValues }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [savedValues, setSavedValues] = useState(() => ({ ...initial, appDisplayName: initial.appDisplayName.trim(), supportContact: initial.supportContact.trim() }));
  const [saving, setSaving] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);
  const dirty = values.emailSendingEnabled !== savedValues.emailSendingEnabled
    || values.ocrEnabled !== savedValues.ocrEnabled
    || values.automaticCyclesEnabled !== savedValues.automaticCyclesEnabled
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
      if (!response.ok) throw new Error(data.error ?? "บันทึกการตั้งค่าไม่สำเร็จ");
      const saved = { ...values, appDisplayName: values.appDisplayName.trim(), supportContact: values.supportContact.trim() };
      setValues(saved);
      setSavedValues(saved);
      setShowSavedFeedback(true);
      window.setTimeout(() => setShowSavedFeedback(false), 5000);
      toast.success("บันทึกการตั้งค่าระบบแล้ว");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "บันทึกการตั้งค่าไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      <DataPanel title="บริการของระบบ">
        {fields.map((field) => <SettingRow key={field.key} label={field.label} description={field.description} control={<Switch checked={values[field.key]} onCheckedChange={(checked) => change(field.key, checked)} aria-label={field.label} />} className="border-t border-border first:border-t-0" />)}
      </DataPanel>

      <DataPanel title="การแสดงผล" description="ชื่อที่แสดงเมื่อสมาชิกเพิ่มเว็บไว้บนหน้าจอหลัก">
        <SettingRow label="ชื่อแอป PWA" description="ใช้ชื่อไม่เกิน 60 ตัวอักษร" htmlFor="system-display-name" control={<Input id="system-display-name" value={values.appDisplayName} onChange={(event) => change("appDisplayName", event.target.value)} maxLength={60} />} layout="stacked" />
      </DataPanel>

      <DataPanel title="ช่องทางติดต่อแอดมิน" description="แสดงเมื่อเข้าใช้งานไม่ได้ เช่น รุ่นปิดหรือบัญชีถูกปิด">
        <SettingRow
          label="ช่องทางติดต่อ"
          description="ลิงก์ (เช่น LINE OpenChat) อีเมล หรือข้อความ เว้นว่างไว้เพื่อซ่อน"
          htmlFor="system-support-contact"
          control={<div className="flex w-full flex-col gap-1.5">
            <Input
              id="system-support-contact"
              value={values.supportContact}
              onChange={(event) => change("supportContact", event.target.value)}
              maxLength={SUPPORT_CONTACT_MAX_LENGTH}
              aria-invalid={contactError ? true : undefined}
              aria-describedby={contactError ? "system-support-contact-error" : undefined}
              placeholder="https://line.me/..."
            />
            {contactError && <p id="system-support-contact-error" className="text-caption text-destructive">{contactError}</p>}
          </div>}
          layout="stacked"
        />
      </DataPanel>

      <StickyActionBar open={dirty || showSavedFeedback} label="การบันทึกการตั้งค่าระบบ" anchor="bottom">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" aria-live="polite" className="text-body-sm font-medium">{dirty ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก" : "บันทึกการตั้งค่าระบบแล้ว"}</p>
          {dirty && <div className="flex flex-col-reverse gap-2 sm:flex-row"><Button variant="ghost" disabled={saving} onClick={() => { setShowSavedFeedback(false); setValues(savedValues); }}><RotateCcwIcon aria-hidden />คืนค่า</Button><Button disabled={saving || Boolean(contactError)} onClick={save}>บันทึกการตั้งค่า</Button></div>}
        </div>
      </StickyActionBar>
    </div>
  );
}
