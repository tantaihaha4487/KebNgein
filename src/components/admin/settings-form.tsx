"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ClockIcon, MailIcon, ZapIcon } from "lucide-react";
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
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PromptPayQrPreview } from "@/components/admin/promptpay-qr-preview";
import {
  formatEmailTemplateError,
  OPTIONAL_PLACEHOLDERS,
  REQUIRED_PLACEHOLDERS,
  renderEmailTemplate,
  SAMPLE_PLACEHOLDER_VALUES,
  validateEmailTemplate,
} from "@/lib/email/template";
import { maskPromptPayId, normalizePromptPayId, validatePromptPayId } from "@/lib/validation/promptpay-id";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";
import { isValidAmountBaht } from "@/lib/validation/amount";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { StickyActionBar } from "@/components/admin-ui/sticky-action-bar";

export type SettingsFormValues = {
  promptPayId: string;
  promptPayRecipientName: string;
  emailTemplateSubject: string;
  emailTemplateBody: string;
  includeAdminsInCollections: boolean;
  adminSlipEmailsEnabled: boolean;
  sendCycleNoticesInstantly: boolean;
  defaultCycleSendTime: string;
  defaultUrgentDueBehavior: "today" | "tomorrow";
  treasuryOpeningBalanceBaht: number;
};

export function SettingsForm({
  initial,
  cohortCode,
}: {
  initial: SettingsFormValues;
  cohortCode: string;
}) {
  const router = useRouter();
  const initialRecipientName = normalizePromptPayRecipientName(initial.promptPayRecipientName);
  const [values, setValues] = useState<SettingsFormValues>(initial);
  const [savedValues, setSavedValues] = useState<SettingsFormValues>(() => ({
    ...initial,
    promptPayId: normalizePromptPayId(initial.promptPayId),
    promptPayRecipientName: initialRecipientName.valid
      ? initialRecipientName.value
      : initial.promptPayRecipientName,
  }));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);

  const promptPayResult = useMemo(() => validatePromptPayId(values.promptPayId), [values.promptPayId]);
  const comparablePromptPayId = promptPayResult.valid ? promptPayResult.value : values.promptPayId;
  const recipientNameResult = normalizePromptPayRecipientName(values.promptPayRecipientName);
  const comparableRecipientName = recipientNameResult.valid ? recipientNameResult.value : values.promptPayRecipientName;
  const templateResult = useMemo(
    () => validateEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody),
    [values.emailTemplateSubject, values.emailTemplateBody]
  );
  const preview = useMemo(
    () => renderEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody),
    [values.emailTemplateSubject, values.emailTemplateBody]
  );

  const promptPayChanged = promptPayResult.valid && promptPayResult.value !== savedValues.promptPayId;
  // An empty or half-typed time only matters while a send time is actually in use — the API
  // rejects it either way, so block the save here rather than after a round trip.
  const sendTimeValid =
    values.sendCycleNoticesInstantly || /^([01]\d|2[0-3]):[0-5]\d$/.test(values.defaultCycleSendTime);
  const openingBalanceValid = isValidAmountBaht(values.treasuryOpeningBalanceBaht) && values.treasuryOpeningBalanceBaht >= 0;
  const canSave = promptPayResult.valid && recipientNameResult.valid && templateResult.valid && sendTimeValid && openingBalanceValid;
  const hasChanges = (Object.keys(values) as (keyof SettingsFormValues)[]).some((key) =>
    key === "promptPayId"
      ? comparablePromptPayId !== savedValues.promptPayId
      : key === "promptPayRecipientName"
        ? comparableRecipientName !== savedValues.promptPayRecipientName
        : values[key] !== savedValues[key]
  );

  function set<K extends keyof SettingsFormValues>(key: K, value: SettingsFormValues[K]) {
    setShowSavedFeedback(false);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit() {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "บันทึกไม่สำเร็จ");
        return;
      }
      const saved = {
        ...values,
        promptPayId: normalizePromptPayId(values.promptPayId),
        promptPayRecipientName: recipientNameResult.valid ? recipientNameResult.value : values.promptPayRecipientName,
      };
      setValues(saved);
      setSavedValues(saved);
      setShowSavedFeedback(true);
      window.setTimeout(() => setShowSavedFeedback(false), 5000);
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
      <nav aria-label="ส่วนการตั้งค่ารุ่น" className="flex flex-wrap gap-2 rounded-md border border-border bg-card p-3">
        <a href="#settings-promptpay" className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-11" })}>PromptPay</a>
        <a href="#settings-email" className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-11" })}>เทมเพลตอีเมล</a>
        <a href="#settings-collections" className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-11" })}>การเก็บเงิน</a>
        <a href="#settings-treasury" className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-11" })}>กองกลาง</a>
      </nav>

      <DataPanel id="settings-promptpay" className="scroll-mt-32 lg:scroll-mt-28" title="PromptPay" description="ใช้สำหรับสร้าง QR รับเงินทุกรายการเก็บเงิน การเปลี่ยนแปลง PromptPay ต้องยืนยันก่อนบันทึก">
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="promptPayId">PromptPay ID</Label>
            <Input
              id="promptPayId"
              value={values.promptPayId}
              onChange={(e) => set("promptPayId", e.target.value)}
              placeholder="เบอร์โทร 10 หลัก หรือเลขบัตรประชาชน 13 หลัก"
              aria-invalid={!promptPayResult.valid}
            />
            {!promptPayResult.valid ? (
              <p className="text-body-sm text-destructive">{promptPayResult.error}</p>
            ) : promptPayResult.value === "" ? (
              <p className="text-body-sm text-subtle-foreground">ยังไม่ได้ตั้งค่า PromptPay ID — ระบบจะสร้าง QR รับเงินไม่ได้จนกว่าจะตั้งค่า</p>
            ) : (
              <p className="text-body-sm text-subtle-foreground">ตัวอย่างที่ปิดบัง: {maskPromptPayId(promptPayResult.value)}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="promptPayRecipientName">ชื่อผู้รับเงิน (ไม่บังคับ)</Label>
            <Input
              id="promptPayRecipientName"
              value={values.promptPayRecipientName}
              maxLength={100}
              onChange={(e) => set("promptPayRecipientName", e.target.value)}
              aria-invalid={!recipientNameResult.valid}
              aria-describedby="promptPayRecipientName-hint"
            />
            <p id="promptPayRecipientName-hint" className={recipientNameResult.valid ? "text-body-sm text-subtle-foreground" : "text-body-sm text-destructive"}>
              {recipientNameResult.valid
                ? "ชื่อบัญชีที่ผู้โอนจะเห็นในแอปธนาคาร เพื่อให้สมาชิกตรวจสอบก่อนโอน"
                : recipientNameResult.error}
            </p>
          </div>
          <PromptPayQrPreview
            promptPayId={promptPayResult.valid ? promptPayResult.value : ""}
            unsaved={promptPayChanged}
          />
        </div>
      </DataPanel>

      <DataPanel id="settings-email" className="scroll-mt-32 lg:scroll-mt-28" title="เทมเพลตอีเมล" description="ตรวจสอบเนื้อหาอีเมลและการแจ้งแอดมินเมื่อมีสลิปใหม่">
        <div className="flex flex-col gap-4 p-4 sm:p-6">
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
            <ul className="flex flex-col gap-1 text-body-sm text-destructive">
              {templateResult.errors.map((error) => (
                <li key={`${error.type}-${error.placeholder}`}>{formatEmailTemplateError(error)}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-body-sm font-medium">ตัวแปรที่ใช้ได้</p>
            <div className="flex flex-wrap gap-1.5">
              {REQUIRED_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="default">{`{${p}}`}</Badge>
              ))}
              {OPTIONAL_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="outline">{`{${p}}`}</Badge>
              ))}
            </div>
            <p className="text-body-sm text-subtle-foreground">
              {"{creditApplied}"} คือเครดิตคงเหลือที่ถูกนำมาหักลบยอดรอบนี้ และ {"{carriedDebt}"}{" "}
              คือยอดค้างชำระจากรอบก่อนที่ถูกนำมาบวกเพิ่ม ทั้งสองค่าเป็นจำนวนบวกเสมอ และมีได้ครั้งละอย่างเดียว
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <MailIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
                <p className="truncate text-body-sm font-medium">ตัวอย่างอีเมล</p>
              </div>
              <Badge variant="outline">ข้อมูลตัวอย่าง</Badge>
            </div>
            <div className="p-4 sm:p-6">
              <article className="mx-auto w-full max-w-2xl overflow-hidden rounded-lg border border-border border-t-4 border-t-primary bg-card">
                <header className="border-b border-border px-5 py-4">
                  <p className="text-body-sm font-semibold text-foreground">KebNgein <span className="font-normal text-subtle-foreground">· เก็บเงิน</span></p>
                  <p className="mt-2 text-caption text-subtle-foreground">ถึง: สมชาย ใจดี</p>
                  <p className="mt-4 text-caption text-subtle-foreground">หัวข้ออีเมล</p>
                  <h3 className="mt-1 break-words font-heading text-h3 text-foreground">{preview.subject}</h3>
                </header>
                <div className="flex flex-col gap-4 p-5">
                  <div>
                    <p className="text-caption font-medium text-subtle-foreground">รายการเก็บเงินใหม่</p>
                    <p className="mt-1 font-heading text-body font-semibold text-foreground">{SAMPLE_PLACEHOLDER_VALUES.collectionTitle}</p>
                  </div>
                  <div className="flex flex-col gap-3 rounded-lg bg-muted/40 p-4 text-body-sm text-foreground">
                    {preview.body.split(/\n{2,}/).map((paragraph, index) => (
                      <p key={index} className="whitespace-pre-wrap break-words">{paragraph}</p>
                    ))}
                  </div>
                  <div className="rounded-md bg-primary-soft px-4 py-3 text-center text-body-sm font-semibold text-primary-soft-foreground">
                    ดูรายการและอัปโหลดสลิป
                  </div>
                </div>
                <footer className="border-t border-border px-5 py-3 text-center text-caption text-subtle-foreground">
                  KebNgein · อีเมลแจ้งเตือนจากระบบ
                </footer>
              </article>
            </div>
          </div>
          <SettingToggle
            label="แจ้งเตือนแอดมินเมื่อมีการส่งสลิป"
            description="ส่งอีเมลแจ้งแอดมินทุกครั้งที่สมาชิกอัปโหลดสลิปใหม่"
            checked={values.adminSlipEmailsEnabled}
            onChange={(v) => set("adminSlipEmailsEnabled", v)}
          />
        </div>
      </DataPanel>

      <DataPanel id="settings-collections" className="scroll-mt-32 lg:scroll-mt-28" title="การเก็บเงิน" description="กำหนดวันครบกำหนดและการแจ้งเตือนของรายการเก็บเงิน">
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <CycleNoticeTimingSetting
            instant={values.sendCycleNoticesInstantly}
            time={values.defaultCycleSendTime}
            onInstantChange={(v) => set("sendCycleNoticesInstantly", v)}
            onTimeChange={(v) => set("defaultCycleSendTime", v)}
          />

          <div className="flex flex-col gap-2">
            <Label htmlFor="defaultUrgentDueBehavior">วันครบกำหนดเริ่มต้นของรายการเร่งด่วน</Label>
            <select
              id="defaultUrgentDueBehavior"
              value={values.defaultUrgentDueBehavior}
              onChange={(event) => set("defaultUrgentDueBehavior", event.target.value as SettingsFormValues["defaultUrgentDueBehavior"])}
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm"
            >
              <option value="today">วันนี้</option>
              <option value="tomorrow">พรุ่งนี้</option>
            </select>
            <p className="text-caption text-subtle-foreground">ใช้เป็นวันที่เริ่มต้นในแบบฟอร์ม ผู้สร้างยังเลือกวันอื่นได้ก่อนยืนยัน</p>
          </div>

          <SettingToggle
            label="รวมแอดมินในรายการเก็บเงิน"
            description="แอดมินจะถูกเรียกเก็บเงินเหมือนสมาชิกทั่วไปด้วย เฉพาะแอดมินที่เชื่อมรหัสนักศึกษาแล้วเท่านั้น (ตรวจสอบได้ที่หน้าจัดการสมาชิก)"
            checked={values.includeAdminsInCollections}
            onChange={(v) => set("includeAdminsInCollections", v)}
          />
        </div>
      </DataPanel>

      <DataPanel id="settings-treasury" className="scroll-mt-32 lg:scroll-mt-28" title="กองกลาง" description="กำหนดยอดเริ่มต้นของกองกลางรุ่นนี้">
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="treasuryOpeningBalanceBaht">ยอดยกมา (฿)</Label>
            <Input
              id="treasuryOpeningBalanceBaht"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={values.treasuryOpeningBalanceBaht}
              onChange={(e) => set("treasuryOpeningBalanceBaht", Number(e.target.value))}
              className="font-money"
              aria-invalid={!openingBalanceValid}
            />
            {!openingBalanceValid && (
              <p className="text-body-sm text-destructive">ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง</p>
            )}
            <p className="text-caption text-subtle-foreground">เงินคงเหลือจากก่อนเริ่มใช้ระบบกองกลาง</p>
          </div>
        </div>
      </DataPanel>

      <StickyActionBar open={hasChanges || showSavedFeedback} anchor="bottom" label="การบันทึกการตั้งค่ารุ่น">
        <span role="status" aria-live="polite" className="min-w-0 flex-1 px-1 text-body-sm text-foreground">
          {hasChanges ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก" : "บันทึกการตั้งค่าแล้ว"}
        </span>
        {hasChanges && (
          <>
            <Button type="button" variant="ghost" onClick={() => setValues(savedValues)} disabled={saving}>คืนค่า</Button>
            <Button type="button" onClick={handleSaveClick} disabled={saving || !canSave}>บันทึกการตั้งค่า</Button>
          </>
        )}
      </StickyActionBar>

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

/**
 * When a recurring collection's emails go out.
 *
 * Shaped like the SettingToggle rows it sits among — same bordered row, same switch on the
 * right — so it reads as one more on/off decision rather than a different kind of control.
 * The time field only exists while it is relevant: an admin sending instantly should not
 * have to look at, or wonder about, a time they are not using.
 *
 * The line under the field is the point of the whole component. "ส่งเวลา 08:00" leaves the
 * real question unanswered — what happens when the cycle itself runs after 08:00 — and an
 * admin can only find out by waiting a day to see. Saying it outright costs one sentence.
 */
function CycleNoticeTimingSetting({
  instant,
  time,
  onInstantChange,
  onTimeChange,
}: {
  instant: boolean;
  time: string;
  onInstantChange: (value: boolean) => void;
  onTimeChange: (value: string) => void;
}) {
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          {/* A <Label htmlFor> would name the wrong element: Base UI's Switch puts `id` on an
              aria-hidden proxy input, not on the role="switch" button. aria-labelledby names
              the button itself — the same reason SettingToggle uses plain spans. */}
          <span id="cycle-send-timing-label" className="text-body-sm font-medium">
            ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที
          </span>
          <span id="cycle-send-timing-description" className="text-body-sm text-subtle-foreground">
            มีผลกับรายการที่ระบบสร้างจากรอบประจำเท่านั้น รายการเร่งด่วนจะส่งทันทีเสมอ
          </span>
        </div>
        <Switch
          aria-labelledby="cycle-send-timing-label"
          aria-describedby="cycle-send-timing-description"
          checked={instant}
          onCheckedChange={onInstantChange}
        />
      </div>

      {instant ? (
        <p className="flex items-start gap-2 text-body-sm text-subtle-foreground">
          <ZapIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          อีเมลจะถูกส่งทันทีที่ระบบสร้างรายการ (ตรวจคิวทุก 5 นาที)
        </p>
      ) : (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <Label htmlFor="defaultCycleSendTime">เวลาส่ง (เวลาไทย)</Label>
          <Input
            id="defaultCycleSendTime"
            type="time"
            // Wide enough for a 12-hour rendering ("08:00 AM" + the picker icon). The widget
            // follows the *browser's* locale, not the stored 24-hour value, so a w-32 that
            // fits a Thai browser clips on an en-US one.
            className="w-40"
            value={time}
            onChange={(e) => onTimeChange(e.target.value)}
            aria-invalid={!validTime}
          />
          {validTime ? (
            <p className="flex items-start gap-2 text-body-sm text-subtle-foreground">
              <ClockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              อีเมลจะรอส่งเวลา {time} น. ของวันที่ระบบสร้างรายการ ถ้าสร้างหลังเวลานั้นแล้ว จะส่งเวลา {time} น.
              ของวันถัดไป
            </p>
          ) : (
            <p className="text-body-sm text-destructive">กรุณาระบุเวลาในรูปแบบ HH:MM</p>
          )}
        </div>
      )}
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
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;

  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-card p-3">
      <div className="flex flex-col gap-0.5">
        <span id={labelId} className="text-body-sm font-medium">{label}</span>
        <span id={descriptionId} className="text-body-sm text-subtle-foreground">{description}</span>
      </div>
      <Switch
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        checked={checked}
        onCheckedChange={onChange}
      />
    </div>
  );
}
