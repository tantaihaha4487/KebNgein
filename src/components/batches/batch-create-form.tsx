"use client";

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
};

type BatchPreview = {
  cohorts: PreviewCohort[];
  amountPerMemberSatang: number;
  grandTotalSatang: number;
};

type BatchCreateResult = {
  ok: true;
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

type ApiError = { error?: string; batchId?: string };

export function BatchCreateForm({
  cohorts,
  initialDueDate,
}: {
  cohorts: CohortOption[];
  initialDueDate: string;
}) {
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [amountBaht, setAmountBaht] = useState("");
  const [dueDate, setDueDate] = useState(initialDueDate);
  const [selectedGroupIds, setSelectedGroupIds] = useState(() => cohorts.map((cohort) => cohort.groupId));
  const [preview, setPreview] = useState<BatchPreview | null>(null);
  const [result, setResult] = useState<BatchCreateResult | null>(null);
  const [step, setStep] = useState<"details" | "confirm" | "result">("details");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const [retryBatchId, setRetryBatchId] = useState<string | null>(null);
  const [partialError, setPartialError] = useState<string | null>(null);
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
      toast.error("เลือกรุ่นอย่างน้อย 1 รุ่น");
      return;
    }

    setLoadingPreview(true);
    try {
      const response = await fetch("/api/admin/system/batches/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, reason, amountBaht, dueDate, groupIds: selectedGroupIds }),
      });
      const data = await response.json().catch(() => null) as (BatchPreview & ApiError) | null;
      if (!response.ok || !data || !Array.isArray(data.cohorts)) {
        toast.error(data?.error ?? "ตรวจสอบข้อมูลไม่สำเร็จ");
        return;
      }
      setPreview(data);
      setRetryBatchId(null);
      setPartialError(null);
      setStep("confirm");
    } catch {
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!preview) return;
    const hasEmptyCohort = preview.cohorts.some((cohort) => cohort.memberCount === 0);
    if (hasEmptyCohort && !retryBatchId) return;

    setCreating(true);
    try {
      const response = await fetch("/api/admin/system/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          reason,
          amountBaht,
          dueDate,
          groupIds: selectedGroupIds,
          ...(retryBatchId ? { batchId: retryBatchId } : {}),
        }),
      });
      const data = await response.json().catch(() => null) as (BatchCreateResult & ApiError) | null;
      if (!response.ok || !data?.ok) {
        if (data?.batchId) {
          setRetryBatchId(data.batchId);
          setPartialError(data.error ?? "สร้างรายการได้บางรุ่น กดปุ่มด้านล่างเพื่อลองทำส่วนที่เหลืออีกครั้ง");
        } else {
          toast.error(data?.error ?? "สร้างรายการข้ามรุ่นไม่สำเร็จ");
        }
        return;
      }
      setResult(data);
      setPartialError(null);
      setStep("result");
    } catch {
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setCreating(false);
    }
  }

  const stepRail = <StepRail
    steps={[{ id: "details", label: "รายละเอียด" }, { id: "confirm", label: "ตรวจสอบก่อนยืนยัน" }, { id: "result", label: "ผลลัพธ์" }]}
    current={step}
    completed={step === "details" ? [] : step === "confirm" ? ["details"] : ["details", "confirm"]}
  />;

  if (step === "result" && result) {
    return (
      <div className="flex flex-col gap-6">
        {stepRail}
        <header className="flex items-start gap-3 rounded-md border border-success/20 bg-success/[0.08] p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-success/[0.12] text-success-foreground"><CheckCheckIcon className="size-5" aria-hidden /></span>
          <div className="min-w-0"><h2 className="font-heading text-h3 text-foreground"><span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/25">สร้างรายการข้ามรุ่นเรียบร้อยแล้ว</span></h2><p className="mt-1 text-body-sm text-subtle-foreground">แต่ละรุ่นได้รับรายการเก็บเงินของตัวเอง</p></div>
        </header>

        <DataPanel title="ผลการสร้างรายการ" count={result.cohorts.length} description="ตรวจผลแยกตามรุ่นและเปิดรายการเก็บเงินได้จากแต่ละแถว">
          <div className="hidden @2xl/page:block">
            <Table>
              <TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead className="text-right">สมาชิก</TableHead><TableHead className="text-right">ยอดรวมตั้งต้น</TableHead><TableHead>รายการเก็บเงิน</TableHead></TableRow></TableHeader>
              <TableBody>{result.cohorts.map((row) => {
                const cohort = cohortById.get(row.groupId);
                return <TableRow key={row.groupId}>
                  <TableCell><CohortDisplay cohort={cohort} code={row.cohortCode} /></TableCell>
                  <TableCell className="text-right">{row.memberCount.toLocaleString("th-TH")} คน</TableCell>
                  <TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell>
                  <TableCell><div className="flex flex-wrap items-center gap-3"><Button nativeButton={false} variant="outline" size="sm" render={<Link href={`/admin/${cohort?.cohortCode ?? row.cohortCode}/collections/${row.collectionId}`} />}>เปิดรายการเก็บเงิน</Button><span className="text-caption text-subtle-foreground">{row.createdNow ? "สร้างใหม่" : "ใช้รายการที่สร้างไว้ก่อนแล้ว"}</span></div></TableCell>
                </TableRow>;
              })}</TableBody>
              <TableFooter><TableRow><TableCell colSpan={2}>ยอดรวมตั้งต้นของชุดนี้ (รวมทุกรุ่นที่เลือก)</TableCell><TableCell className="text-right"><MoneyAmount satang={result.grandTotalSatang} className="text-h3" /></TableCell><TableCell /></TableRow></TableFooter>
            </Table>
          </div>
          <RowCardList className="@2xl/page:hidden">{result.cohorts.map((row) => {
            const cohort = cohortById.get(row.groupId);
            return <RowCard key={row.groupId} title={<CohortDisplay cohort={cohort} code={row.cohortCode} />} subtitle={`${row.memberCount.toLocaleString("th-TH")} คน · ${row.createdNow ? "สร้างใหม่" : "ใช้รายการที่สร้างไว้ก่อนแล้ว"}`} amount={<MoneyAmount satang={row.expectedTotalSatang} />}>
              <Button className="w-full" nativeButton={false} variant="outline" render={<Link href={`/admin/${cohort?.cohortCode ?? row.cohortCode}/collections/${row.collectionId}`} />}>เปิดรายการเก็บเงิน</Button>
            </RowCard>;
          })}</RowCardList>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/60 px-4 py-4 sm:px-6 @2xl/page:hidden"><span className="text-body-sm font-medium">ยอดรวมตั้งต้นของชุดนี้ (รวมทุกรุ่นที่เลือก)</span><MoneyAmount satang={result.grandTotalSatang} className="text-h3" /></div>
        </DataPanel>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap">
          <Button className="w-full sm:w-auto" nativeButton={false} variant="outline" render={<Link href="/admin/system/batches" />}>ดูรายการข้ามรุ่นทั้งหมด</Button>
          <Button className="w-full sm:w-auto" nativeButton={false} render={<Link href="/admin/system/batches/new" />}>สร้างรายการข้ามรุ่นอีกชุด</Button>
        </div>
      </div>
    );
  }

  if (step === "confirm" && preview) {
    const hasEmptyCohort = preview.cohorts.some((cohort) => cohort.memberCount === 0);
    return (
      <div className="flex flex-col gap-6">
        {stepRail}
        <DataPanel title={<span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/25">ตรวจสอบก่อนยืนยัน</span>} description="ตรวจจำนวนสมาชิก ยอดรวม และตัวอย่างอีเมลของแต่ละรุ่นให้เรียบร้อย" elevated>
          <dl className="grid gap-4 border-t border-border px-4 py-4 sm:grid-cols-2 sm:px-6">
            <SummaryItem label="หัวข้อรายการ">{title}</SummaryItem>
            <SummaryItem label="จำนวนเงินต่อคน"><MoneyAmount satang={preview.amountPerMemberSatang} /></SummaryItem>
            <SummaryItem label="วันครบกำหนด">{formatAdminDateInputValue(dueDate) || "—"}</SummaryItem>
            <SummaryItem label="เหตุผล">{reason}</SummaryItem>
          </dl>

          <div className="hidden @2xl/page:block">
            <Table>
              <TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead className="text-right">สมาชิก</TableHead><TableHead className="text-right">ยอดรวมตั้งต้นก่อนปรับเครดิต/ยอดค้าง</TableHead></TableRow></TableHeader>
              <TableBody>{preview.cohorts.map((row) => <TableRow key={row.groupId}><TableCell><CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} /></TableCell><TableCell className="text-right">{row.memberCount.toLocaleString("th-TH")} คน</TableCell><TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell></TableRow>)}</TableBody>
              <TableFooter><TableRow><TableCell colSpan={2}>ยอดรวมตั้งต้นของชุดนี้ (รวมทุกรุ่นที่เลือก)</TableCell><TableCell className="text-right"><MoneyAmount satang={preview.grandTotalSatang} className="text-h3" /></TableCell></TableRow></TableFooter>
            </Table>
          </div>
          <RowCardList className="@2xl/page:hidden">{preview.cohorts.map((row) => <RowCard key={row.groupId} title={<CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} />} subtitle={`${row.memberCount.toLocaleString("th-TH")} คน`} amount={<MoneyAmount satang={row.expectedTotalSatang} />} />)}</RowCardList>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/60 px-4 py-4 sm:px-6 @2xl/page:hidden"><span className="text-body-sm font-medium">ยอดรวมตั้งต้นของชุดนี้ (รวมทุกรุ่นที่เลือก)</span><MoneyAmount satang={preview.grandTotalSatang} className="text-h3" /></div>

          {(hasEmptyCohort && !retryBatchId) && <Alert variant="destructive" className="mx-4 my-4 sm:mx-6"><InfoIcon aria-hidden /><AlertDescription>ทุกรุ่นที่เลือกต้องมีสมาชิกที่เข้าเงื่อนไขอย่างน้อย 1 คน กรุณากลับไปเลือกรุ่นใหม่</AlertDescription></Alert>}
          {partialError && <Alert variant="destructive" className="mx-4 my-4 sm:mx-6"><InfoIcon aria-hidden /><AlertDescription>{partialError} ระบบเก็บรหัสสำหรับลองต่อไว้แล้ว กรุณากดปุ่มลองอีกครั้งโดยไม่แก้ข้อมูล</AlertDescription></Alert>}

          <section className="flex flex-col gap-4 border-t border-border px-4 py-5 sm:px-6" aria-labelledby="batch-email-preview-title">
            <div><h3 id="batch-email-preview-title" className="font-heading text-h4 text-foreground">ตัวอย่างอีเมลแยกตามรุ่น</h3><p className="text-body-sm text-subtle-foreground">แต่ละแท็บใช้แม่แบบและ PromptPay ของรุ่นนั้น</p></div>
            <Tabs defaultValue={preview.cohorts[0]?.groupId ?? ""}>
              <TabsList variant="line" className="h-11 w-full overflow-x-auto">
                {preview.cohorts.map((row) => <TabsTrigger key={row.groupId} value={row.groupId} className="min-h-11 min-w-max px-4"><CohortDisplay cohort={cohortById.get(row.groupId)} code={row.cohortCode} /></TabsTrigger>)}
              </TabsList>
              {preview.cohorts.map((row) => <TabsContent key={row.groupId} value={row.groupId} className="pt-3"><div className="flex max-h-[24rem] flex-col gap-2 overflow-y-auto rounded-md border bg-muted/30 p-4"><p className="break-words font-semibold">{row.emailPreview.subject}</p><p className="whitespace-pre-wrap break-words text-body-sm text-subtle-foreground">{row.emailPreview.body}</p></div></TabsContent>)}
            </Tabs>
          </section>

          <div className="border-t border-border px-4 py-4 sm:px-6"><Alert><InfoIcon aria-hidden /><AlertDescription>เมื่อยืนยัน ระบบจะสร้างรายการเร่งด่วนหนึ่งรายการต่อรุ่น และเข้าคิวอีเมลแจ้งสมาชิกที่มียอดต้องจ่าย โดยใช้แม่แบบของแต่ละรุ่น อีเมลจะถูกส่งผ่านคิวแจ้งเตือนหลังสร้างรายการ</AlertDescription></Alert></div>
          <div className="flex flex-col-reverse gap-3 border-t border-border px-4 py-4 sm:flex-row sm:justify-between sm:px-6">
            <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={creating || Boolean(retryBatchId)} onClick={() => { setPreview(null); setStep("details"); }}><ArrowLeftIcon aria-hidden />กลับไปแก้ข้อมูล</Button>
            <Button type="button" className="w-full sm:w-auto" disabled={creating || (hasEmptyCohort && !retryBatchId)} onClick={() => void handleConfirm()}>{creating && <LoaderCircleIcon className="animate-spin" aria-hidden />}{retryBatchId ? "ลองสร้างส่วนที่เหลืออีกครั้ง" : "ยืนยันสร้างรายการข้ามรุ่น"}</Button>
          </div>
        </DataPanel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {stepRail}
      <form onSubmit={handlePreview} className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_20rem]">
        <DataPanel title={<span ref={stepHeadingRef} tabIndex={-1} className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/25">รายละเอียดรายการ</span>} description="กรอกรายละเอียด แล้วตรวจยอดสมาชิกและตัวอย่างอีเมลก่อนยืนยัน">
          <div className="flex flex-col gap-4 border-t border-border px-4 py-4 sm:px-6">
            <div className="flex flex-col gap-2"><Label htmlFor="batch-title">หัวข้อรายการ</Label><Input id="batch-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></div>
            <div className="flex flex-col gap-2"><Label htmlFor="batch-reason">เหตุผล</Label><Textarea id="batch-reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} required /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2"><Label htmlFor="batch-amount">จำนวนเงินต่อคน (฿)</Label><Input id="batch-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amountBaht} onChange={(event) => setAmountBaht(event.target.value)} className="font-money" required /><p className="text-caption text-subtle-foreground">ระบบคำนวณและบันทึกยอดเป็นสตางค์</p></div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="batch-due-date">วันครบกำหนด</Label>
                <DateInput
                  id="batch-due-date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  aria-describedby="batch-due-date-selected"
                  required
                />
                <p id="batch-due-date-selected" aria-live="polite" className="rounded-md bg-secondary/60 px-3 py-2 text-body-sm font-medium text-foreground">
                  วันครบกำหนดที่เลือก: {formatAdminDateInputValue(dueDate) || "—"}
                </p>
              </div>
            </div>

            <fieldset className="flex flex-col gap-3 border-t border-border pt-4">
              <legend className="font-medium">เลือกรุ่นที่ต้องการเก็บเงิน</legend>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setSelectedGroupIds(cohorts.map((cohort) => cohort.groupId))}>เลือกทุกรุ่น</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedGroupIds([])}>ล้างการเลือก</Button>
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
              <p className="text-caption text-subtle-foreground">ค่าเริ่มต้นเลือกรุ่นที่เปิดใช้งานทั้งหมด รุ่นที่เก็บถาวรจะไม่แสดงในรายการ</p>
            </fieldset>

            <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:justify-between">
              <Button nativeButton={false} type="button" variant="outline" className="w-full sm:w-auto" render={<Link href="/admin/system/batches" />}>กลับรายการข้ามรุ่น</Button>
              <Button type="submit" className="w-full sm:w-auto" disabled={loadingPreview || cohorts.length === 0}>{loadingPreview && <LoaderCircleIcon className="animate-spin" aria-hidden />}ตรวจสอบและไปขั้นยืนยัน</Button>
            </div>
          </div>
        </DataPanel>

        <aside className="min-w-0 @4xl/page:sticky @4xl/page:top-4 @4xl/page:self-start">
          <DataPanel title="สรุปเบื้องต้น" description="จำนวนสมาชิกและยอดรวมจะแสดงหลังตรวจสอบ">
            <dl className="divide-y divide-border border-t border-border">
              <SummaryItem label="รุ่นที่เลือก">{selectedGroupIds.length.toLocaleString("th-TH")} รุ่น</SummaryItem>
              <SummaryItem label="จำนวนเงินต่อคน">{summaryAmountSatang === null ? "—" : <MoneyAmount satang={summaryAmountSatang} />}</SummaryItem>
              <SummaryItem label="วันครบกำหนด">{formatAdminDateInputValue(dueDate) || "—"}</SummaryItem>
            </dl>
          </DataPanel>
        </aside>
      </form>
    </div>
  );
}

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-h-16 flex-col justify-center gap-1 px-4 py-3 sm:px-6"><dt className="text-caption text-subtle-foreground">{label}</dt><dd className="text-body-sm font-medium text-foreground">{children}</dd></div>;
}

function CohortDisplay({ cohort, code }: { cohort: CohortOption | undefined; code: string }) {
  return <span className="inline-flex min-w-0 items-center gap-2"><CohortMonogram code={code} size="sm" /><span className="min-w-0">{cohort?.badge ?? `รุ่น ${code}`}</span></span>;
}
