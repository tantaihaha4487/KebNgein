"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Settings2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export type SystemSettingValues = {
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  automaticCyclesEnabled: boolean;
  appDisplayName: string;
};

const fields: Array<{ key: keyof Pick<SystemSettingValues, "emailSendingEnabled" | "ocrEnabled" | "automaticCyclesEnabled">; label: string; description: string }> = [
  { key: "emailSendingEnabled", label: "เปิดการส่งอีเมล", description: "อนุญาตให้คิวแจ้งเตือนส่งอีเมลถึงสมาชิก" },
  { key: "ocrEnabled", label: "เปิดอ่านข้อความจากสลิป", description: "ใช้ OCR เป็นข้อมูลช่วยตรวจสอบ ยอดจริงยังยึดตามข้อมูลที่สมาชิกส่ง" },
  { key: "automaticCyclesEnabled", label: "สร้างรอบเก็บเงินอัตโนมัติ", description: "อนุญาตให้ระบบทำงานตามรอบเก็บเงินที่ตั้งไว้ของแต่ละรุ่น" },
];

export function SystemSettingsForm({ initial }: { initial: SystemSettingValues }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/admin/system/settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "บันทึกการตั้งค่าไม่สำเร็จ");
      toast.success("บันทึกการตั้งค่าระบบแล้ว");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "บันทึกการตั้งค่าไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>การทำงานของระบบ</CardTitle><CardDescription>การตั้งค่าเหล่านี้มีผลกับทุกรุ่นและบันทึกประวัติการเปลี่ยนแปลงไว้</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-2">
          {fields.map((field) => <label key={field.key} className="flex min-h-16 items-center justify-between gap-4 rounded-md border border-border p-4">
            <span className="flex flex-col gap-1"><span className="text-body-sm font-medium">{field.label}</span><span className="text-caption text-subtle-foreground">{field.description}</span></span>
            <Switch checked={values[field.key]} onCheckedChange={(checked) => setValues((current) => ({ ...current, [field.key]: checked }))} aria-label={field.label} />
          </label>)}
          <div className="mt-4 flex flex-col gap-2"><Label htmlFor="system-display-name">ชื่อแอป PWA</Label><Input id="system-display-name" value={values.appDisplayName} onChange={(event) => setValues((current) => ({ ...current, appDisplayName: event.target.value }))} maxLength={60} /><p className="text-caption text-subtle-foreground">ชื่อที่แสดงเมื่อเพิ่มเว็บไว้บนหน้าจอหลัก สูงสุด 60 ตัวอักษร</p></div>
          <div className="mt-2 flex justify-end"><Button disabled={saving} onClick={save}><Settings2Icon aria-hidden />บันทึกการตั้งค่า</Button></div>
        </CardContent>
      </Card>
    </div>
  );
}
