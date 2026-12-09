"use client";

import { batchesBatchCreateFormMessages as messages } from "@/i18n/messages/th/admin/batches";
import { formatMessage } from "@/i18n/format-message";


import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeftIcon, CheckCheckIcon, InfoIcon, LoaderCircleIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { StepRail } from "@/components/admin-ui/step-rail";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatAdminDateInputValue } from "@/components/admin/admin-date-format";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

import { PaymentDestinationChoice, PaymentDestinationDetails } from "@/components/admin/payment-destination-choice";
import { paymentDestinationUi as destinationCopy } from "@/i18n/messages/th/admin/payment-destination";
import type { PaymentDestinationSource, PaymentDestinationSummary } from "@/lib/payment-destination/types";

type BatchRequest = {
  title: string;
  reason: string;
  amountBaht: string;
  dueDate: string;
  groupIds: string[];
  paymentDestinationSource: PaymentDestinationSource;
};

type CohortOption = {
  groupId: string;
  cohortCode: string;
  badge: ReactNode;
};

type PreviewCohort = {
  groupId: string;
  cohortCode: string;
  memberCount: number;
  expectedTotalSatang: number;
  emailPreview: { subject: string; body: string };
  paymentDestination: PaymentDestinationSummary;
};

type BatchPreview = {
  cohorts: PreviewCohort[];
  amountPerMemberSatang: number;
  destinationHash: string | null;
  requestId: string;
  request: BatchRequest;
  grandTotalSatang: number;
};

type BatchCreateResult = {
  ok: true;
  complete: boolean;
  batchId: string;
  cohorts: Array<{
    groupId: string;
    cohortCode: string;
    collectionId: string;
    memberCount: number;
    expectedTotalSatang: number;
    createdNow: boolean;
  }>;
  grandTotalSatang: number;
};

type ApiError = { error?: string; batchId?: string; code?: string };

export function BatchCreateForm({
  cohorts,
  initialDueDate,
}: {
  cohorts: CohortOption[];
  initialDueDate: string;
}) {
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [paymentDestinationSource, setPaymentDestinationSource] = useState<PaymentDestinationSource>("cohort");
  const [amountBaht, setAmountBaht] = useState("");
  const [dueDate, setDueDate] = useState(initialDueDate);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<BatchPreview | null>(null);
  const [result, setResult] = useState<BatchCreateResult | null>(null);
  const [step, setStep] = useState<"details" | "confirm" | "result">("details");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const [retryBatchId, setRetryBatchId] = useState<string | null>(null);
  const [partialError, setPartialError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [retryRequestId, setRetryRequestId] = useState<string | null>(null);
  const stepHeadingRef = useRef<HTMLSpanElement>(null);
  const previousStep = useRef(step);
  const cohortById = new Map(cohorts.map((cohort) => [cohort.groupId, cohort]));
  const numericAmount = Number(amountBaht);
  const summaryAmountSatang = isValidPositiveAmountBaht(numericAmount) ? bahtToSatang(numericAmount) : null;

  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    stepHeadingRef.current?.focus();
  }, [step]);

  function toggleCohort(groupId: string, checked: boolean) {
    setSelectedGroupIds((current) => {
      if (checked) return current.includes(groupId) ? current : [...current, groupId];
      return current.filter((id) => id !== groupId);
    });
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedGroupIds.length === 0) {
      toast.error(messages.errorToast);
      return;
    }

    const request = { title, reason, amountBaht, dueDate, groupIds: selectedGroupIds, paymentDestinationSource };
    setLoadingPreview(true);
    try {
      const response = await fetch("/api/admin/system/batches/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const data = await response.json().catch(() => null) as (BatchPreview & ApiError) | null;
      if (!response.ok || !data || !Array.isArray(data.cohorts)) {
        toast.error(data?.error ?? messages.errorToast2);
        return;
      }
      setPreview({ ...data, request, requestId: retryRequestId ?? crypto.randomUUID() });
      setUncertain(false);
      setRetryBatchId(null);
      setPartialError(null);
      setStep("confirm");
    } catch {
      toast.error(messages.errorToast3);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!preview || creating) return;
    const hasEmptyCohort = preview.cohorts.some((cohort) => cohort.memberCount === 0);
    if ((hasEmptyCohort || !preview.destinationHash) && !retryBatchId) return;

    setCreating(true);
    try {
      const response = await fetch("/api/admin/system/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...preview.request,
          requestId: preview.requestId,
          destinationHash: preview.destinationHash,
          ...(retryBatchId ? { batchId: retryBatchId } : {}),
        }),
      });
      const data = await response.json().catch(() => null) as (BatchCreateResult & ApiError) | null;
      if (!response.ok || !data?.ok) {
        if (data?.batchId) {
          setRetryBatchId(data.batchId);
          setPartialError(data.error ?? messages.create);
        } else {
          toast.error(data?.error ?? messages.errorToast4);
          if (data?.code === "PAYMENT_DESTINATION_CHANGED" || data?.code === "PAYMENT_DESTINATION_UNAVAILABLE") {
            // An earlier request with no response might still be finishing. Keep its key so a new preview cannot duplicate it.
            if (uncertain) setRetryRequestId(preview.requestId);
            setPreview(null);
            setStep("details");
          } else if (response.status >= 500 || !data) {
            setUncertain(true);
          }
        }
        return;
      }
      if (!data.complete) {
        setRetryBatchId(data.batchId);
        setPartialError(destinationCopy.retryUncertain);
        return;
      }
      setResult(data);
      setPartialError(null);
      setStep("result");
    } catch {
      setUncertain(true);
      toast.error(messages.errorToast3);
    } finally {
      setCreating(false);
    }
  }

  const stepRail = <StepRail
    steps={[{ id: "details", label: messages.label }, { id: "confirm", label: messages.label2 }, { id: "result", label: messages.label3 }]}
    current={step}
    completed={step === "details" ? [] : step === "confirm" ? ["details"] : ["details", "confirm"]}
  />;

  if (step === "result" && result) {
    return (
      <div className="flex flex-col gap-6">
        {stepRail}
        <header className="flex items-start gap-3 rounded-md border border-success/20 bg-success/[0.08] p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-success/[0.12] text-success-foreground"><CheckCheckIcon className="size-5" aria-hidden /></span>
          <div className="min-w-0"><h2 className="font-heading text-h3 text-foreground"><span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.create2}</span></h2></div>
        </header>

        <DataPanel title={messages.title}>
          <div className="hidden @2xl/page:block">
            <Table>
              <TableHeader><TableRow><TableHead>{messages.cohort}</TableHead><TableHead className="text-right">{messages.members}</TableHead><TableHead className="text-right">{messages.copy}</TableHead><TableHead>{messages.collection}</TableHead></TableRow></TableHeader>
              <TableBody>{result.cohorts.map((row) => {
                const cohort = cohortById.get(row.groupId);
                return <TableRow key={row.groupId}>
                  <TableCell><CohortDisplay cohort={cohort} code={row.cohortCode} /></TableCell>
                  <TableCell className="text-right">{row.memberCount.toLocaleString("th-TH")}{messages.copy2}</TableCell>
                  <TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell>
                  <TableCell><div className="flex flex-wrap items-center gap-3"><Button nativeButton={false} variant="outline" size="sm" render={<Link href={`/admin/${cohort?.cohortCode ?? row.cohortCode}/collections/${row.collectionId}`} />}>{messages.copy3}</Button><span className="text-caption text-subtle-foreground">{row.createdNow ? messages.create3 : messages.text}</span></div></TableCell>
                </TableRow>;
              })}</TableBody>
              <TableFooter><TableRow><TableCell colSpan={2}>{messages.copy4}</TableCell><TableCell className="text-right"><MoneyAmount satang={result.grandTotalSatang} className="text-h3" /></TableCell><TableCell /></TableRow></TableFooter>
            </Table>
          </div>
          <RowCardList className="@2xl/page:hidden">{result.cohorts.map((row) => {
            const cohort = cohortById.get(row.groupId);
            return <RowCard key={row.groupId} title={<CohortDisplay cohort={cohort} code={row.cohortCode} />} subtitle={formatMessage(messages.subtitle, { memberCount: `${row.memberCount.toLocaleString("th-TH")}`, value2: `${row.createdNow ? messages.create3 : messages.text}` })} amount={<MoneyAmount satang={row.expectedTotalSatang} />}>
              <Button className="w-full" nativeButton={false} variant="outline" render={<Link href={`/admin/${cohort?.cohortCode ?? row.cohortCode}/collections/${row.collectionId}`} />}>{messages.copy3}</Button>
            </RowCard>;
          })}</RowCardList>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/60 px-4 py-4 sm:px-6 @2xl/page:hidden"><span className="text-body-sm font-medium">{messages.copy4}</span><MoneyAmount satang={result.grandTotalSatang} className="text-h3" /></div>
        </DataPanel>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap">
          <Button className="w-full sm:w-auto" nativeButton={false} variant="outline" render={<Link href="/admin/system/batches" />}>{messages.view}</Button>
          <Button className="w-full sm:w-auto" nativeButton={false} render={<Link href="/admin/system/batches/new" />}>{messages.create4}</Button>
        </div>
      </div>
    );
  }

  if (step === "confirm" && preview) {
    const hasEmptyCohort = preview.cohorts.some((cohort) => cohort.memberCount === 0);
    const unready = !preview.destinationHash;
    return (
      <div className="flex flex-col gap-6">
        {stepRail}
        <DataPanel title={<span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.label2}</span>} elevated>
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] border-t border-border px-4 sm:px-6">
            <SummaryItem label={messages.label4}>{preview.request.title}</SummaryItem>
            <SummaryItem label={messages.label5}><MoneyAmount satang={preview.amountPerMemberSatang} /></SummaryItem>
            <SummaryItem label={messages.label6}>{formatAdminDateInputValue(preview.request.dueDate) || "—"}</SummaryItem>
            <SummaryItem label={messages.reason}>{preview.request.reason}</SummaryItem>
            <SummaryItem label={destinationCopy.legend}>{preview.request.paymentDestinationSource === "system_default" ? destinationCopy.system : destinationCopy.batchCohort}</SummaryItem>
          </dl>

          <div className="hidden @2xl/page:block">
            <Table>
              <TableHeader><TableRow><TableHead>{messages.cohort}</TableHead><TableHead>{destinationCopy.legend}</TableHead><TableHead className="text-right">{messages.members}</TableHead><TableHead className="text-right">{messages.copy5}</TableHead></TableRow></TableHeader>
              <TableBody>{preview.cohorts.map((row) => <TableRow key={row.groupId}><TableCell><CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} /></TableCell><TableCell><PaymentDestinationDetails summary={row.paymentDestination} /></TableCell><TableCell className="text-right">{row.memberCount.toLocaleString("th-TH")}{messages.copy2}</TableCell><TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell></TableRow>)}</TableBody>
              <TableFooter><TableRow><TableCell colSpan={3}>{messages.copy4}</TableCell><TableCell className="text-right"><MoneyAmount satang={preview.grandTotalSatang} className="text-h3" /></TableCell></TableRow></TableFooter>
            </Table>
          </div>
          <RowCardList className="@2xl/page:hidden">{preview.cohorts.map((row) => <RowCard key={row.groupId} title={<CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} />} subtitle={formatMessage(messages.subtitle2, { memberCount: `${row.memberCount.toLocaleString("th-TH")}` })} amount={<MoneyAmount satang={row.expectedTotalSatang} />}><PaymentDestinationDetails summary={row.paymentDestination} /></RowCard>)}</RowCardList>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/60 px-4 py-4 sm:px-6 @2xl/page:hidden"><span className="text-body-sm font-medium">{messages.copy4}</span><MoneyAmount satang={preview.grandTotalSatang} className="text-h3" /></div>

          {(hasEmptyCohort && !retryBatchId) && <Alert variant="destructive" className="mx-4 my-4 sm:mx-6"><InfoIcon aria-hidden /><AlertDescription>{messages.copy6}</AlertDescription></Alert>}
          {unready && <Alert variant="destructive" className="mx-4 my-4 sm:mx-6"><AlertDescription>{destinationCopy.unreadyBatch}</AlertDescription></Alert>}
          {uncertain && <Alert className="mx-4 my-4 sm:mx-6"><AlertDescription>{destinationCopy.retryUncertain}</AlertDescription></Alert>}
          {partialError && <Alert variant="destructive" className="mx-4 my-4 sm:mx-6"><InfoIcon aria-hidden /><AlertDescription>{partialError}{messages.copy7}</AlertDescription></Alert>}

          <section className="flex flex-col gap-4 border-t border-border px-4 py-5 sm:px-6" aria-labelledby="batch-email-preview-title">
            <div><h3 id="batch-email-preview-title" className="font-heading text-h4 text-foreground">{messages.copy8}</h3><p className="text-body-sm text-subtle-foreground">{messages.copy9}</p></div>
            <Tabs defaultValue={preview.cohorts[0]?.groupId ?? ""}>
              <TabsList variant="line" className="h-11 w-full overflow-x-auto">
                {preview.cohorts.map((row) => <TabsTrigger key={row.groupId} value={row.groupId} className="min-h-11 min-w-max px-4"><CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} /></TabsTrigger>)}
              </TabsList>
              {preview.cohorts.map((row) => <TabsContent key={row.groupId} value={row.groupId} className="pt-3"><div tabIndex={0} aria-label={formatMessage(messages.ariaLabel, { cohortCode: `${row.cohortCode}` })} className="flex max-h-[24rem] flex-col gap-2 overflow-y-auto rounded-md border bg-muted/30 p-4"><p className="break-words font-semibold">{row.emailPreview.subject}</p><p className="whitespace-pre-wrap break-words text-body-sm text-subtle-foreground">{row.emailPreview.body}</p></div></TabsContent>)}
            </Tabs>
          </section>

          <div className="border-t border-border px-4 py-4 sm:px-6"><Alert><InfoIcon aria-hidden /><AlertDescription>{messages.create5}</AlertDescription></Alert></div>
          <div className="flex flex-col-reverse gap-3 border-t border-border px-4 py-4 sm:flex-row sm:justify-between sm:px-6">
            <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={creating || uncertain || Boolean(retryBatchId)} onClick={() => { setPreview(null); setStep("details"); }}><ArrowLeftIcon aria-hidden />{messages.copy10}</Button>
            <Button type="button" className="w-full sm:w-auto" disabled={creating || ((hasEmptyCohort || unready) && !retryBatchId)} onClick={() => void handleConfirm()}>{creating && <LoaderCircleIcon className="animate-spin" aria-hidden />}{retryBatchId || uncertain ? destinationCopy.retry : messages.confirm}</Button>
          </div>
        </DataPanel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {stepRail}
      <form onSubmit={handlePreview} className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_20rem]">
        <DataPanel title={<span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.title2}</span>}>
          <div className="flex flex-col gap-4 border-t border-border px-4 py-4 sm:px-6">
            <div className="flex flex-col gap-2"><Label htmlFor="batch-title">{messages.label4}</Label><Input id="batch-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></div>
            <div className="flex flex-col gap-2"><Label htmlFor="batch-reason">{messages.reason}</Label><Textarea id="batch-reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} required /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2"><Label htmlFor="batch-amount">{messages.copy11}</Label><Input id="batch-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amountBaht} onChange={(event) => setAmountBaht(event.target.value)} className="font-money" required /><p className="text-caption text-subtle-foreground">{messages.copy12}</p></div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="batch-due-date">{messages.label6}</Label>
                <DateInput
                  id="batch-due-date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  required
                />
              </div>
            </div>

            <PaymentDestinationChoice
              name="batch-payment-destination"
              value={paymentDestinationSource}
              onChange={setPaymentDestinationSource}
              batch
              disabled={loadingPreview}
            />

            <fieldset className="flex flex-col gap-3 border-t border-border pt-4">
              <legend className="font-medium">{messages.select}</legend>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setSelectedGroupIds(cohorts.map((cohort) => cohort.groupId))}>{messages.select2}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedGroupIds([])}>{messages.copy13}</Button>
              </div>
              <div className="grid gap-2 @2xl/page:grid-cols-2 @4xl/page:grid-cols-3">
                {cohorts.map((cohort) => {
                  const checked = selectedGroupIds.includes(cohort.groupId);
                  const checkboxId = `batch-cohort-${cohort.cohortCode}`;
                  return <label key={cohort.groupId} htmlFor={checkboxId} className={`flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-md border px-4 py-2 transition-colors ${checked ? "border-primary bg-primary/[0.04]" : "border-border bg-card hover:bg-secondary/50"}`}>
                    <Checkbox id={checkboxId} checked={checked} onCheckedChange={(value) => toggleCohort(cohort.groupId, value === true)} />
                    <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2"><CohortMonogram code={cohort.cohortCode} size="md" /><span className="min-w-0">{cohort.badge}</span></span>
                  </label>;
                })}
              </div>
              <p className="text-caption text-subtle-foreground">{messages.copy14}</p>
            </fieldset>

            <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:justify-between">
              <Button nativeButton={false} type="button" variant="outline" className="w-full sm:w-auto" render={<Link href="/admin/system/batches" />}>{messages.copy15}</Button>
              <Button type="submit" className="w-full sm:w-auto" disabled={loadingPreview || selectedGroupIds.length === 0}>{loadingPreview && <LoaderCircleIcon className="animate-spin" aria-hidden />}{messages.copy16}</Button>
            </div>
          </div>
        </DataPanel>

        <aside className="min-w-0 @4xl/page:sticky @4xl/page:top-4 @4xl/page:self-start">
          <DataPanel title={messages.title3}>
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <SummaryItem label={messages.label7}>{selectedGroupIds.length.toLocaleString("th-TH")}{messages.cohort2}</SummaryItem>
              <SummaryItem label={messages.label5}>{summaryAmountSatang === null ? "—" : <MoneyAmount satang={summaryAmountSatang} />}</SummaryItem>
            </dl>
            {selectedGroupIds.length === 0 && <p className="border-t border-border px-4 py-3 text-caption text-subtle-foreground sm:px-6">{messages.select3}</p>}
          </DataPanel>
        </aside>
      </form>
    </div>
  );
}

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return <>
    <dt className="border-t border-border py-4 pr-3 pl-4 text-caption text-subtle-foreground sm:pl-6">{label}</dt>
    <dd className="border-t border-border py-4 pr-4 text-right text-body-sm font-medium text-foreground sm:pr-6">{children}</dd>
  </>;
}

function CohortDisplay({ cohort, code }: { cohort: CohortOption | undefined; code: string }) {
  return <span className="inline-flex min-w-0 items-center gap-2"><CohortMonogram code={code} size="sm" /><span className="min-w-0">{cohort?.badge ?? formatMessage(messages.text3, { code: `${code}` })}</span></span>;
}
