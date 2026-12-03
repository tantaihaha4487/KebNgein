"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2Icon, InfoIcon, Loader2Icon, ShieldAlertIcon, WifiIcon } from "lucide-react";
import { formatMessage } from "@/i18n/format-message";
import { systemSlipVerificationSettingsMessages as messages } from "@/i18n/messages/th/admin/system";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { SettingRow } from "@/components/admin-ui/setting-row";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
  SLIP_VERIFICATION_TIMEOUT_MAX_MS,
  SLIP_VERIFICATION_TIMEOUT_MIN_MS,
  type ExternalSlipProvider,
  type PublicSlipVerificationSettings,
} from "@/lib/slip-verification/types";

export function SlipVerificationSettings({ initial }: { initial: PublicSlipVerificationSettings }) {
  const router = useRouter();
  const [saved, setSaved] = useState<PublicSlipVerificationSettings>(initial);
  const [provider, setProvider] = useState<ExternalSlipProvider>(initial.provider);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [slipOkBranchId, setSlipOkBranchId] = useState(initial.slipOkBranchId);
  const [customEndpointUrl, setCustomEndpointUrl] = useState(initial.customEndpointUrl);
  const [customAuthHeaderName, setCustomAuthHeaderName] = useState(initial.customAuthHeaderName || "Authorization");
  const [timeoutMs, setTimeoutMs] = useState(String(initial.timeoutMs || SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const keyMissingForAction = !saved.encryptionKeyConfigured && (provider !== "none" || apiKey.trim() !== "");

  async function handleSave() {
    setSaving(true);
    setTestResult(null);
    try {
      const parsedTimeout = Number.parseInt(timeoutMs, 10);
      const response = await fetch("/api/admin/system/settings/slip-verification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(apiKey.trim() !== "" ? { apiKey: apiKey.trim() } : {}),
          clearApiKey,
          slipOkBranchId: slipOkBranchId.trim(),
          customEndpointUrl: customEndpointUrl.trim(),
          customAuthHeaderName: customAuthHeaderName.trim() || "Authorization",
          timeoutMs: Number.isInteger(parsedTimeout) ? parsedTimeout : SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string; settings?: PublicSlipVerificationSettings }
        | null;
      if (!response.ok || !data?.settings) {
        toast.error(data?.error ?? messages.saveError);
        return;
      }
      setSaved(data.settings);
      setProvider(data.settings.provider);
      setSlipOkBranchId(data.settings.slipOkBranchId);
      setCustomEndpointUrl(data.settings.customEndpointUrl);
      setCustomAuthHeaderName(data.settings.customAuthHeaderName);
      setTimeoutMs(String(data.settings.timeoutMs));
      setApiKey("");
      setClearApiKey(false);
      toast.success(messages.saveSuccess);
      router.refresh();
    } catch {
      toast.error(messages.networkError);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const parsedTimeout = Number.parseInt(timeoutMs, 10);
      const response = await fetch("/api/admin/system/settings/slip-verification/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(apiKey.trim() !== "" ? { apiKey: apiKey.trim() } : {}),
          clearApiKey,
          slipOkBranchId: slipOkBranchId.trim(),
          customEndpointUrl: customEndpointUrl.trim(),
          customAuthHeaderName: customAuthHeaderName.trim() || "Authorization",
          timeoutMs: Number.isInteger(parsedTimeout) ? parsedTimeout : SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok) {
        const message = data?.error ?? messages.testError;
        setTestResult({ ok: false, message });
        toast.error(message);
        return;
      }
      const message = data?.message ?? (data?.ok ? messages.testError : messages.testError);
      setTestResult({ ok: Boolean(data?.ok), message });
      if (data?.ok) {
        toast.success(message);
      } else {
        toast.error(message);
      }
    } catch {
      setTestResult({ ok: false, message: messages.networkError });
      toast.error(messages.networkError);
    } finally {
      setTesting(false);
    }
  }

  return (
    <DataPanel
      title={messages.sectionTitle}
      description={messages.sectionDescription}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {testResult && (
              <p
                role="status"
                aria-live="polite"
                className={
                  testResult.ok
                    ? "inline-flex items-center gap-1.5 text-body-sm text-success-foreground"
                    : "inline-flex items-center gap-1.5 text-body-sm text-destructive-hover"
                }
              >
                {testResult.ok ? (
                  <CheckCircle2Icon className="size-4 shrink-0" aria-hidden />
                ) : (
                  <ShieldAlertIcon className="size-4 shrink-0" aria-hidden />
                )}
                <span>{testResult.message}</span>
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              disabled={saving || testing || provider === "none"}
              onClick={() => void handleTest()}
            >
              {testing ? <Loader2Icon className="animate-spin" aria-hidden /> : <WifiIcon aria-hidden />}
              {testing ? messages.testingButton : messages.testButton}
            </Button>
            <Button
              type="button"
              disabled={saving || testing || keyMissingForAction}
              onClick={() => void handleSave()}
            >
              {saving && <Loader2Icon className="animate-spin" aria-hidden />}
              {saving ? messages.savingButton : messages.saveButton}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-4 pt-4 sm:px-6">
        {!saved.encryptionKeyConfigured && (
          <Alert variant="destructive">
            <ShieldAlertIcon aria-hidden />
            <AlertDescription>{messages.encryptionMissingWarning}</AlertDescription>
          </Alert>
        )}

        <Alert>
          <InfoIcon aria-hidden />
          <AlertTitle>{messages.outboundDataTitle}</AlertTitle>
          <AlertDescription>{messages.outboundDataDescription}</AlertDescription>
        </Alert>
      </div>

      <SettingRow
        label={messages.providerLabel}
        htmlFor="slip-verification-provider"
        layout="stacked"
        control={
          <select
            id="slip-verification-provider"
            value={provider}
            onChange={(event) => {
              setProvider(event.target.value as ExternalSlipProvider);
              setTestResult(null);
            }}
            className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-body-sm text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <option value="none">{messages.providerNone}</option>
            <option value="slipok">{messages.providerSlipOk}</option>
            <option value="easyslip">{messages.providerEasySlip}</option>
            <option value="thunder">{messages.providerThunder}</option>
            <option value="custom">{messages.providerCustom}</option>
          </select>
        }
      />

      {provider === "slipok" && (
        <SettingRow
          label={messages.branchIdLabel}
          htmlFor="slip-verification-branch-id"
          layout="stacked"
          className="border-t border-border"
          control={
            <Input
              id="slip-verification-branch-id"
              value={slipOkBranchId}
              onChange={(event) => setSlipOkBranchId(event.target.value)}
              maxLength={100}
              placeholder={messages.branchIdPlaceholder}
            />
          }
        />
      )}

      {provider === "custom" && (
        <>
          <SettingRow
            label={messages.customUrlLabel}
            description={messages.customUrlHint}
            htmlFor="slip-verification-custom-url"
            layout="stacked"
            className="border-t border-border"
            control={
              <Input
                id="slip-verification-custom-url"
                type="url"
                value={customEndpointUrl}
                onChange={(event) => setCustomEndpointUrl(event.target.value)}
                maxLength={500}
                placeholder={messages.customUrlPlaceholder}
              />
            }
          />
          <SettingRow
            label={messages.customAuthHeaderLabel}
            htmlFor="slip-verification-custom-header"
            layout="stacked"
            className="border-t border-border"
            control={
              <Input
                id="slip-verification-custom-header"
                value={customAuthHeaderName}
                onChange={(event) => setCustomAuthHeaderName(event.target.value)}
                maxLength={64}
                placeholder={messages.customAuthHeaderPlaceholder}
              />
            }
          />
        </>
      )}

      {provider !== "none" && (
        <>
          <SettingRow
            label={
              <span className="flex flex-wrap items-center gap-2">
                <span>{messages.apiKeyLabel}</span>
                {saved.hasApiKey && saved.apiKeyMask ? (
                  <Badge variant="success">
                    {formatMessage(messages.apiKeyConfiguredBadge, { mask: saved.apiKeyMask })}
                  </Badge>
                ) : (
                  <Badge variant="outline">{messages.apiKeyNotSetBadge}</Badge>
                )}
              </span>
            }
            htmlFor="slip-verification-api-key"
            layout="stacked"
            className="border-t border-border"
            control={
              <div className="flex w-full flex-col gap-2">
                <Input
                  id="slip-verification-api-key"
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    if (event.target.value.trim() !== "") setClearApiKey(false);
                  }}
                  placeholder={saved.hasApiKey ? messages.apiKeyPlaceholderReplace : messages.apiKeyPlaceholderNew}
                />
                {saved.hasApiKey && (
                  <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-caption text-subtle-foreground">
                    <Checkbox
                      checked={clearApiKey}
                      onCheckedChange={(checked) => {
                        setClearApiKey(checked === true);
                        if (checked === true) setApiKey("");
                      }}
                    />
                    <span>{messages.clearApiKeyLabel}</span>
                  </label>
                )}
              </div>
            }
          />

          <SettingRow
            label={messages.timeoutLabel}
            description={messages.timeoutHint}
            htmlFor="slip-verification-timeout"
            layout="stacked"
            className="border-t border-border"
            control={
              <Input
                id="slip-verification-timeout"
                type="number"
                min={SLIP_VERIFICATION_TIMEOUT_MIN_MS}
                max={SLIP_VERIFICATION_TIMEOUT_MAX_MS}
                step={500}
                value={timeoutMs}
                onChange={(event) => setTimeoutMs(event.target.value)}
              />
            }
          />
        </>
      )}
    </DataPanel>
  );
}
