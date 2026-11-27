"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  Loader2Icon,
  PlugZapIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { SettingRow } from "@/components/admin-ui/setting-row";
import { StickyActionBar } from "@/components/admin-ui/sticky-action-bar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  POLICY_META,
  PROVIDER_META,
  SLIP_VERIFY_POLICIES,
  SLIP_VERIFY_PROVIDERS,
  type SlipVerificationPolicy,
  type SlipVerificationProviderId,
} from "@/lib/slip-verification/types";
import type { PublicSlipApiSettings } from "@/lib/slip-verification/config";
import { cn } from "@/lib/utils";

type FormValues = {
  enabled: boolean;
  provider: SlipVerificationProviderId;
  policy: SlipVerificationPolicy;
  autoApproveExactMatch: boolean;
  timeoutMs: number;
  branchId: string;
  customUrl: string;
  customAuthHeader: string;
};

function toFormValues(settings: PublicSlipApiSettings): FormValues {
  return {
    enabled: settings.enabled,
    provider: settings.provider,
    policy: settings.policy,
    autoApproveExactMatch: settings.autoApproveExactMatch,
    timeoutMs: settings.timeoutMs,
    branchId: settings.branchId,
    customUrl: settings.customUrl,
    customAuthHeader: settings.customAuthHeader || "Authorization",
  };
}

export function SlipApiManager({ initial }: { initial: PublicSlipApiSettings }) {
  const router = useRouter();
  const [serverState, setServerState] = useState<PublicSlipApiSettings>(initial);
  const [values, setValues] = useState<FormValues>(() => toFormValues(initial));
  const [savedValues, setSavedValues] = useState<FormValues>(() => toFormValues(initial));
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; testedAt: string } | null>(
    initial.lastTestedAt && initial.lastTestMessage !== null && initial.lastTestOk !== null
      ? {
          ok: initial.lastTestOk,
          message: initial.lastTestMessage,
          testedAt: initial.lastTestedAt,
        }
      : null
  );

  const dirty =
    values.enabled !== savedValues.enabled ||
    values.provider !== savedValues.provider ||
    values.policy !== savedValues.policy ||
    values.autoApproveExactMatch !== savedValues.autoApproveExactMatch ||
    values.timeoutMs !== savedValues.timeoutMs ||
    values.branchId.trim() !== savedValues.branchId.trim() ||
    values.customUrl.trim() !== savedValues.customUrl.trim() ||
    values.customAuthHeader.trim() !== savedValues.customAuthHeader.trim() ||
    apiKeyInput.trim() !== "" ||
    clearApiKey;

  const providerMeta = PROVIDER_META[values.provider];

  function updateField<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setShowSavedFeedback(false);
    setValues((current) => ({ ...current, [key]: value }));
  }

  function resetDraft() {
    setShowSavedFeedback(false);
    setValues(savedValues);
    setApiKeyInput("");
    setClearApiKey(false);
  }

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/admin/system/slip-api", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: values.provider === "none" ? false : values.enabled,
          provider: values.provider,
          policy: values.policy,
          autoApproveExactMatch: values.autoApproveExactMatch,
          timeoutMs: Number(values.timeoutMs) || 5000,
          branchId: values.branchId.trim(),
          customUrl: values.customUrl.trim(),
          customAuthHeader: values.customAuthHeader.trim() || "Authorization",
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
          clearApiKey,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        settings?: PublicSlipApiSettings;
      };
      if (!response.ok || !data.settings) {
        throw new Error(data.error ?? "บันทึกการตั้งค่า API ไม่สำเร็จ");
      }

      const nextForm = toFormValues(data.settings);
      setServerState(data.settings);
      setValues(nextForm);
      setSavedValues(nextForm);
      setApiKeyInput("");
      setClearApiKey(false);
      setShowSavedFeedback(true);
      window.setTimeout(() => setShowSavedFeedback(false), 5000);
      toast.success("บันทึกการตั้งค่า API ตรวจสลิปแล้ว");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "บันทึกการตั้งค่า API ไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  async function runConnectionTest() {
    if (dirty) {
      toast.error("กรุณาบันทึกการตั้งค่าก่อนทดสอบการเชื่อมต่อ");
      return;
    }
    setTesting(true);
    try {
      const response = await fetch("/api/admin/system/slip-api/test", {
        method: "POST",
      });
      const data = (await response.json()) as {
        ok?: boolean;
        message?: string;
        testedAt?: string;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "ทดสอบการเชื่อมต่อไม่สำเร็จ");
      }
      const result = {
        ok: Boolean(data.ok),
        message: data.message ?? "",
        testedAt: data.testedAt ?? new Date().toISOString(),
      };
      setTestResult(result);
      if (result.ok) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ทดสอบการเชื่อมต่อไม่สำเร็จ");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-24">
      <DataPanel
        title="ขั้นตอนที่ 1: ตรวจสอบภายในระบบ (BOT Mini-QR)"
        description="ทำงานอัตโนมัติก่อนเสมอทุกใบ เพื่อลดการเสียโควตา API ภายนอก"
        actions={<Badge variant="secondary">เปิดใช้งานเสมอ</Badge>}
      >
        <div className="flex items-start gap-3 border-t border-border px-4 py-4 sm:px-6">
          <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
          <div className="min-w-0 space-y-1 text-body-sm text-muted-foreground">
            <p className="font-medium text-foreground">
              บังคับถอดรหัส BOT Mini-QR จากรูปสลิปและเช็กเลขธุรกรรมซ้ำข้ามรุ่น
            </p>
            <p className="text-caption text-subtle-foreground">
              หากรูปไม่มี QR Code มาตรฐานธนาคารไทย หรือเลขธุรกรรมซ้ำกับรายการที่จ่ายแล้ว/รอตรวจสอบอยู่ ระบบจะปฏิเสธทันทีโดยไม่เรียก API ภายนอก
            </p>
          </div>
        </div>
      </DataPanel>

      <DataPanel
        title="ขั้นตอนที่ 2: ผู้ให้บริการ API ตรวจสลิปภายนอก"
        description="เลือกเปลี่ยนผู้ให้บริการได้ทันที API Key ถูกเข้ารหัส AES-256-GCM ก่อนบันทึกลงฐานข้อมูล"
      >
        <SettingRow
          label="เปิดใช้การตรวจสอบผ่าน API ภายนอก"
          description="เมื่อปิดไว้ ระบบจะใช้เฉพาะขั้นตอนที่ 1 (BOT Mini-QR) และให้แอดมินตรวจยอดตามปกติ"
          className="border-t border-border"
          control={
            <Switch
              checked={values.provider === "none" ? false : values.enabled}
              disabled={values.provider === "none"}
              onCheckedChange={(checked) => updateField("enabled", checked)}
              aria-label="เปิดใช้การตรวจสอบผ่าน API ภายนอก"
            />
          }
        />

        <div className="border-t border-border px-4 py-4 sm:px-6">
          <p className="text-body-sm font-medium text-foreground">ผู้ให้บริการ (Provider)</p>
          <p className="mt-1 text-caption text-subtle-foreground">
            เลือกผู้ให้บริการที่ต้องการเชื่อมต่อหลังผ่านการตรวจ BOT Mini-QR
          </p>
          <div role="radiogroup" aria-label="เลือกผู้ให้บริการตรวจสลิป" className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {SLIP_VERIFY_PROVIDERS.map((id) => {
              const meta = PROVIDER_META[id];
              const selected = values.provider === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    updateField("provider", id);
                    if (id === "none") {
                      updateField("enabled", false);
                    } else if (!values.enabled && values.provider === "none") {
                      updateField("enabled", true);
                    }
                  }}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
                    selected
                      ? "border-primary bg-primary-soft/50 ring-1 ring-primary"
                      : "border-border bg-card hover:bg-secondary/50"
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2 text-body-sm font-medium text-foreground">
                    <span>{meta.label}</span>
                    {serverState.envFallbackProvider === id && (
                      <Badge variant="outline">พบค่าใน .env</Badge>
                    )}
                  </span>
                  <span className="text-caption text-subtle-foreground">{meta.description}</span>
                </button>
              );
            })}
          </div>
        </div>

        {values.provider !== "none" && (
          <>
            {providerMeta.requiresBranchId && (
              <SettingRow
                label="SlipOK Branch ID"
                description="รหัสสาขา (Branch ID) จากหน้า Dashboard ของ SlipOK"
                layout="stacked"
                className="border-t border-border"
                control={
                  <Input
                    value={values.branchId}
                    onChange={(event) => updateField("branchId", event.target.value)}
                    placeholder="เช่น 12345"
                    maxLength={120}
                  />
                }
              />
            )}

            {providerMeta.requiresCustomUrl && (
              <>
                <SettingRow
                  label="Custom API URL (HTTPS)"
                  description="ระบบจะส่ง POST JSON พร้อม qrPayload, sendingBank, transRef และ expectedAmountSatang"
                  layout="stacked"
                  className="border-t border-border"
                  control={
                    <Input
                      type="url"
                      value={values.customUrl}
                      onChange={(event) => updateField("customUrl", event.target.value)}
                      placeholder="https://slip-verifier.example.com/verify"
                      maxLength={500}
                    />
                  }
                />
                <SettingRow
                  label="Authorization Header Name"
                  description="ชื่อ Header ที่ใช้ส่ง Token/API Key (ค่าเริ่มต้น Authorization)"
                  layout="stacked"
                  className="border-t border-border"
                  control={
                    <Input
                      value={values.customAuthHeader}
                      onChange={(event) => updateField("customAuthHeader", event.target.value)}
                      placeholder="Authorization"
                      maxLength={80}
                    />
                  }
                />
              </>
            )}

            <SettingRow
              label={values.provider === "easyslip" ? "Access Token" : "API Key / Token"}
              description={
                clearApiKey
                  ? "จะล้างคีย์ที่บันทึกไว้เมื่อกดบันทึก"
                  : serverState.hasStoredApiKey
                    ? `ตั้งค่าแล้วในฐานข้อมูล (••••${serverState.apiKeyLast4}) — กรอกเฉพาะเมื่อต้องการเปลี่ยนคีย์ใหม่`
                    : serverState.hasEnvFallback
                      ? "กำลังใช้คีย์สำรองจากตัวแปรสภาพแวดล้อม (.env)"
                      : "ยังไม่ได้ตั้งค่าคีย์ — กรอกเพื่อบันทึกแบบเข้ารหัส"
              }
              layout="stacked"
              className="border-t border-border"
              control={
                <div className="flex w-full flex-col gap-2">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={apiKeyInput}
                    onChange={(event) => {
                      setClearApiKey(false);
                      setShowSavedFeedback(false);
                      setApiKeyInput(event.target.value);
                    }}
                    placeholder={
                      serverState.hasStoredApiKey
                        ? "เว้นว่างไว้เพื่อใช้คีย์เดิม หรือวางคีย์ใหม่..."
                        : "วาง API Key / Token ที่นี่..."
                    }
                    maxLength={500}
                  />
                  {serverState.hasStoredApiKey && !clearApiKey && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="self-start text-destructive hover:text-destructive-hover"
                      onClick={() => {
                        setApiKeyInput("");
                        setClearApiKey(true);
                        setShowSavedFeedback(false);
                      }}
                    >
                      <Trash2Icon className="size-4" aria-hidden />
                      ล้างคีย์ที่บันทึกไว้
                    </Button>
                  )}
                </div>
              }
            />

            <SettingRow
              label="Timeout (มิลลิวินาที)"
              description="ระยะเวลารอคำตอบจาก API ภายนอกสูงสุด (1,000 – 20,000 ms)"
              layout="stacked"
              className="border-t border-border"
              control={
                <Input
                  type="number"
                  min={1000}
                  max={20000}
                  step={500}
                  value={values.timeoutMs}
                  onChange={(event) =>
                    updateField("timeoutMs", Number.parseInt(event.target.value, 10) || 5000)
                  }
                />
              }
            />
          </>
        )}
      </DataPanel>

      {values.provider !== "none" && (
        <DataPanel
          title="นโยบายการตัดสินใจและทดสอบการเชื่อมต่อ"
          description="กำหนดพฤติกรรมเมื่อ API ตรวจพบสลิปไม่ตรง หรือเมื่อ API ภายนอกไม่สามารถติดต่อได้"
          actions={
            <Button
              type="button"
              variant="outline"
              disabled={testing || saving}
              onClick={runConnectionTest}
            >
              {testing ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
              ) : (
                <PlugZapIcon className="size-4" aria-hidden />
              )}
              ทดสอบการเชื่อมต่อ
            </Button>
          }
        >
          {testResult && (
            <div className="border-t border-border px-4 py-3 sm:px-6">
              <Alert variant={testResult.ok ? "default" : "destructive"}>
                <AlertDescription className="flex items-start gap-2">
                  {testResult.ok ? (
                    <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                  ) : (
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  )}
                  <span>{testResult.message}</span>
                </AlertDescription>
              </Alert>
            </div>
          )}

          <div className="border-t border-border px-4 py-4 sm:px-6">
            <p className="text-body-sm font-medium text-foreground">โหมดจัดการผลตรวจจาก API</p>
            <div role="radiogroup" aria-label="โหมดจัดการผลตรวจจาก API" className="mt-3 flex flex-col gap-2.5">
              {SLIP_VERIFY_POLICIES.map((policyId) => {
                const meta = POLICY_META[policyId];
                const selected = values.policy === policyId;
                return (
                  <button
                    key={policyId}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      updateField("policy", policyId);
                      if (policyId === "advisory_only") {
                        updateField("autoApproveExactMatch", false);
                      }
                    }}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring",
                      selected
                        ? "border-primary bg-primary-soft/50 ring-1 ring-primary"
                        : "border-border bg-card hover:bg-secondary/50"
                    )}
                  >
                    <span className="text-body-sm font-medium text-foreground">{meta.label}</span>
                    <span className="text-caption text-subtle-foreground">{meta.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <SettingRow
            label="อนุมัติอัตโนมัติเมื่อยอดและบัญชีผู้รับตรงเป๊ะ"
            description="ทำงานเฉพาะเมื่อ API ยืนยันสถานะ verified, ยอดตรงกับ netAmountDueSatang, บัญชีผู้รับตรงกับ PromptPay รุ่น และไม่มีสลิปต้องสงสัยซ้ำ"
            className="border-t border-border"
            control={
              <Switch
                checked={values.policy === "advisory_only" ? false : values.autoApproveExactMatch}
                disabled={values.policy === "advisory_only"}
                onCheckedChange={(checked) => updateField("autoApproveExactMatch", checked)}
                aria-label="อนุมัติอัตโนมัติเมื่อยอดและบัญชีผู้รับตรงเป๊ะ"
              />
            }
          />
        </DataPanel>
      )}

      <StickyActionBar open={dirty || showSavedFeedback} label="การบันทึกการตั้งค่า API ตรวจสลิป" anchor="bottom">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" aria-live="polite" className="text-body-sm font-medium">
            {dirty ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก" : "บันทึกการตั้งค่า API ตรวจสลิปแล้ว"}
          </p>
          {dirty && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="ghost" disabled={saving} onClick={resetDraft}>
                <RotateCcwIcon aria-hidden />
                คืนค่า
              </Button>
              <Button type="button" disabled={saving} onClick={save}>
                {saving ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : null}
                บันทึกการตั้งค่า
              </Button>
            </div>
          )}
        </div>
      </StickyActionBar>
    </div>
  );
}
