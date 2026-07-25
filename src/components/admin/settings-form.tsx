"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  formatEmailTemplateError,
  OPTIONAL_PLACEHOLDERS,
  REQUIRED_PLACEHOLDERS,
  renderEmailTemplate,
  validateEmailTemplate,
} from "@/lib/email/template";
import { maskPromptPayId, validatePromptPayId } from "@/lib/validation/promptpay-id";

export type SettingsFormValues = {
  promptPayId: string;
  emailTemplateSubject: string;
  emailTemplateBody: string;
  includeAdminsInCollections: boolean;
  adminSlipEmailsEnabled: boolean;
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  autoCyclesEnabled: boolean;
  defaultCycleSendTime: string;
  appDisplayName: string;
};

export function SettingsForm({ initial }: { initial: SettingsFormValues }) {
  const router = useRouter();
  const [values, setValues] = useState<SettingsFormValues>(initial);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const promptPayResult = useMemo(() => validatePromptPayId(values.promptPayId), [values.promptPayId]);
  const templateResult = useMemo(
    () => validateEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody),
    [values.emailTemplateSubject, values.emailTemplateBody]
  );
  const preview = useMemo(
    () => renderEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody),
    [values.emailTemplateSubject, values.emailTemplateBody]
  );

  const promptPayChanged = promptPayResult.valid && promptPayResult.value !== initial.promptPayId;
  const canSave = promptPayResult.valid && templateResult.valid;

  function set<K extends keyof SettingsFormValues>(key: K, value: SettingsFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit() {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "บันทึกไม่สำเร็จ");
        return;
      }
      toast.success("บันทึกการตั้งค่าเรียบร้อย");
      router.refresh();
    } catch {
      toast.error("บันทึกไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  }

  function handleSaveClick() {
    if (!canSave) {
      toast.error("กรุณาแก้ไขข้อผิดพลาดก่อนบันทึก");
      return;
    }
    if (promptPayChanged) {
      setConfirmOpen(true);
      return;
    }
    void submit();
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>PromptPay</CardTitle>
          <CardDescription>ใช้สำหรับสร้าง QR รับเงินทุกรายการเก็บเงิน การเปลี่ยนแปลงต้องยืนยันก่อนบันทึก</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Label htmlFor="promptPayId">PromptPay ID</Label>
          <Input
            id="promptPayId"
            value={values.promptPayId}
            onChange={(e) => set("promptPayId", e.target.value)}
            placeholder="เบอร์โทร 10 หลัก หรือเลขบัตรประชาชน 13 หลัก"
            aria-invalid={!promptPayResult.valid}
          />
          {!promptPayResult.valid ? (
            <p className="text-sm text-destructive">{promptPayResult.error}</p>
          ) : promptPayResult.value === "" ? (
            <p className="text-sm text-muted-foreground">ยังไม่ได้ตั้งค่า PromptPay ID — ระบบจะสร้าง QR รับเงินไม่ได้จนกว่าจะตั้งค่า</p>
          ) : (
            <p className="text-sm text-muted-foreground">ตัวอย่างที่ปิดบัง: {maskPromptPayId(promptPayResult.value)}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>เทมเพลตอีเมล</CardTitle>
          <CardDescription>ใช้สำหรับแจ้งเตือนรายการเก็บเงินทุกครั้ง ตัวแปรที่ไม่รู้จักจะบันทึกไม่ได้</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="emailTemplateSubject">หัวข้ออีเมล</Label>
            <Input
              id="emailTemplateSubject"
              value={values.emailTemplateSubject}
              onChange={(e) => set("emailTemplateSubject", e.target.value)}
              aria-invalid={!templateResult.valid}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="emailTemplateBody">เนื้อหาอีเมล</Label>
            <Textarea
              id="emailTemplateBody"
              rows={10}
              value={values.emailTemplateBody}
              onChange={(e) => set("emailTemplateBody", e.target.value)}
              aria-invalid={!templateResult.valid}
            />
          </div>

          {!templateResult.valid && (
            <ul className="flex flex-col gap-1 text-sm text-destructive">
              {templateResult.errors.map((error) => (
                <li key={`${error.type}-${error.placeholder}`}>{formatEmailTemplateError(error)}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">ตัวแปรที่ใช้ได้</p>
            <div className="flex flex-wrap gap-1.5">
              {REQUIRED_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="default">{`{${p}}`}</Badge>
              ))}
              {OPTIONAL_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="outline">{`{${p}}`}</Badge>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {"{creditApplied}"} คือเครดิตคงเหลือที่ถูกนำมาหักลบยอดรอบนี้ และ {"{carriedDebt}"}{" "}
              คือยอดค้างชำระจากรอบก่อนที่ถูกนำมาบวกเพิ่ม ทั้งสองค่าเป็นจำนวนบวกเสมอ และมีได้ครั้งละอย่างเดียว
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
            <p className="text-sm font-medium">ตัวอย่างอีเมล (ใช้ข้อมูลตัวอย่าง)</p>
            <p className="text-sm font-semibold">{preview.subject}</p>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{preview.body}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ค่าเริ่มต้นระบบ</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="appDisplayName">ชื่อแอปที่แสดงผล</Label>
            <Input
              id="appDisplayName"
              value={values.appDisplayName}
              onChange={(e) => set("appDisplayName", e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="defaultCycleSendTime">เวลาส่งรอบเก็บเงินอัตโนมัติ (ค่าเริ่มต้น)</Label>
            <Input
              id="defaultCycleSendTime"
              type="time"
              className="w-32"
              value={values.defaultCycleSendTime}
              onChange={(e) => set("defaultCycleSendTime", e.target.value)}
            />
          </div>

          <SettingToggle
            label="รวมแอดมินในรายการเก็บเงิน"
            description="แอดมินจะถูกเรียกเก็บเงินเหมือนสมาชิกทั่วไปด้วย เฉพาะแอดมินที่เชื่อมรหัสนักศึกษาแล้วเท่านั้น (ตรวจสอบได้ที่หน้าจัดการสมาชิก)"
            checked={values.includeAdminsInCollections}
            onChange={(v) => set("includeAdminsInCollections", v)}
          />
          <SettingToggle
            label="แจ้งเตือนแอดมินเมื่อมีการส่งสลิป"
            description="ส่งอีเมลแจ้งแอดมินทุกครั้งที่สมาชิกอัปโหลดสลิปใหม่"
            checked={values.adminSlipEmailsEnabled}
            onChange={(v) => set("adminSlipEmailsEnabled", v)}
          />
          <SettingToggle
            label="เปิดใช้งานการส่งอีเมล"
            description="ปิดไว้ได้ระหว่างพัฒนา/ทดสอบเพื่อไม่ให้ส่งอีเมลจริง"
            checked={values.emailSendingEnabled}
            onChange={(v) => set("emailSendingEnabled", v)}
          />
          <SettingToggle
            label="เปิดใช้งาน OCR ช่วยอ่านสลิป"
            description="ระบบจะพยายามอ่านยอดจากสลิปให้อัตโนมัติ (ยังต้องยืนยันโดยแอดมิน)"
            checked={values.ocrEnabled}
            onChange={(v) => set("ocrEnabled", v)}
          />
          <SettingToggle
            label="สร้างรอบเก็บเงินประจำอัตโนมัติ"
            description="ระบบจะสร้างรายการเก็บเงินตามรอบที่ตั้งไว้โดยไม่ต้องกดเอง"
            checked={values.autoCyclesEnabled}
            onChange={(v) => set("autoCyclesEnabled", v)}
          />
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={handleSaveClick} disabled={saving || !canSave}>
          บันทึกการตั้งค่า
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ยืนยันการเปลี่ยน PromptPay ID?</AlertDialogTitle>
            <AlertDialogDescription>
              QR รับเงินทั้งหมดจะเปลี่ยนไปใช้ PromptPay ID ใหม่ทันที: {promptPayResult.valid ? maskPromptPayId(promptPayResult.value) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => void submit()} disabled={saving}>
              ยืนยันบันทึก
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SettingToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{description}</span>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
