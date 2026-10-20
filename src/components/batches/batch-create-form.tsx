"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeftIcon, CheckCircle2Icon, InfoIcon, LoaderCircleIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format-date";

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
  const cohortById = new Map(cohorts.map((cohort) => [cohort.groupId, cohort]));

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

  if (step === "result" && result) {
    return (
      <div className="flex flex-col gap-6">
        <Alert>
          <CheckCircle2Icon aria-hidden />
          <AlertDescription>สร้างรายการข้ามรุ่นเรียบร้อยแล้ว แต่ละรุ่นได้รับรายการเก็บเงินของตัวเอง</AlertDescription>
        </Alert>

        <Card>
          <CardHeader>
            <CardTitle>ผลการสร้างรายการ</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md bg-secondary/60 p-4">
              <span className="text-body-sm text-subtle-foreground">ยอดรวมตั้งต้นรวมทุกรุ่น</span>
              <MoneyAmount satang={result.grandTotalSatang} className="text-h3" />
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>รุ่น</TableHead>
                  <TableHead className="text-right">สมาชิก</TableHead>
                  <TableHead className="text-right">ยอดรวมตั้งต้น</TableHead>
                  <TableHead>รายการเก็บเงิน</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.cohorts.map((row) => {
                  const cohort = cohortById.get(row.groupId);
                  return (
                    <TableRow key={row.groupId}>
                      <TableCell>{cohort?.badge ?? `รุ่น ${row.cohortCode}`}</TableCell>
                      <TableCell className="text-right">{row.memberCount} คน</TableCell>
                      <TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-4">
                          <Button nativeButton={false}
                            variant="outline"
                            size="sm"
                            render={<Link href={`/admin/${cohort?.cohortCode ?? row.cohortCode}/collections/${row.collectionId}`} />}
                          >
                            เปิดรายการเก็บเงิน
                          </Button>
                          <span className="text-caption text-subtle-foreground">
                            {row.createdNow ? "สร้างใหม่" : "ใช้รายการที่สร้างไว้ก่อนแล้ว"}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-4">
          <Button nativeButton={false} variant="outline" render={<Link href="/admin/system/batches" />}>ดูรายการข้ามรุ่นทั้งหมด</Button>
          <Button nativeButton={false} render={<Link href="/admin/system/batches/new" />}>สร้างรายการข้ามรุ่นอีกชุด</Button>
        </div>
      </div>
    );
  }

  if (step === "confirm" && preview) {
    const hasEmptyCohort = preview.cohorts.some((cohort) => cohort.memberCount === 0);
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>ตรวจสอบก่อนยืนยัน</CardTitle>
            <p className="text-body-sm text-subtle-foreground">ตรวจจำนวนสมาชิก ยอดรวม และตัวอย่างอีเมลของแต่ละรุ่นให้เรียบร้อย</p>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-4 rounded-md border p-4 sm:grid-cols-2">
              <div>
                <p className="text-caption text-subtle-foreground">หัวข้อรายการ</p>
                <p className="font-medium">{title}</p>
              </div>
              <div>
                <p className="text-caption text-subtle-foreground">จำนวนเงินต่อคน</p>
                <MoneyAmount satang={preview.amountPerMemberSatang} />
              </div>
              <div>
                <p className="text-caption text-subtle-foreground">วันครบกำหนด</p>
                <p className="font-medium">{formatDate(`${dueDate}T00:00:00.000Z`)}</p>
              </div>
              <div>
                <p className="text-caption text-subtle-foreground">เหตุผล</p>
                <p className="font-medium">{reason}</p>
              </div>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>รุ่น</TableHead>
                  <TableHead className="text-right">สมาชิก</TableHead>
                  <TableHead className="text-right">ยอดรวมตั้งต้นก่อนปรับเครดิต/ยอดค้าง</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.cohorts.map((row) => {
                  const cohort = cohortById.get(row.groupId);
                  return (
                    <TableRow key={row.groupId}>
                      <TableCell>{cohort?.badge ?? `รุ่น ${row.cohortCode}`}</TableCell>
                      <TableCell className="text-right">{row.memberCount} คน</TableCell>
                      <TableCell className="text-right"><MoneyAmount satang={row.expectedTotalSatang} /></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-md bg-secondary/60 p-4">
              <span className="font-medium">ยอดรวมตั้งต้นรวมทุกรุ่น</span>
              <MoneyAmount satang={preview.grandTotalSatang} className="text-h3" />
            </div>

            {hasEmptyCohort && !retryBatchId && (
              <Alert variant="destructive">
                <InfoIcon aria-hidden />
                <AlertDescription>ทุกรุ่นที่เลือกต้องมีสมาชิกที่เข้าเงื่อนไขอย่างน้อย 1 คน กรุณากลับไปเลือกรุ่นใหม่</AlertDescription>
              </Alert>
            )}

            {partialError && (
              <Alert variant="destructive">
                <InfoIcon aria-hidden />
                <AlertDescription>
                  {partialError} ระบบเก็บรหัสสำหรับลองต่อไว้แล้ว กรุณากดปุ่มลองอีกครั้งโดยไม่แก้ข้อมูล
                </AlertDescription>
              </Alert>
            )}

            <section className="flex flex-col gap-4" aria-labelledby="batch-email-preview-title">
              <div>
                <h3 id="batch-email-preview-title" className="font-heading text-h4 text-foreground">ตัวอย่างอีเมลแยกตามรุ่น</h3>
                <p className="text-body-sm text-subtle-foreground">แต่ละแท็บใช้แม่แบบและ PromptPay ของรุ่นนั้น</p>
              </div>
              <Tabs defaultValue={preview.cohorts[0]?.groupId ?? ""}>
                <TabsList variant="line" className="h-11 w-full overflow-x-auto">
                  {preview.cohorts.map((row) => {
                    const cohort = cohortById.get(row.groupId);
                    return (
                      <TabsTrigger key={row.groupId} value={row.groupId} className="min-h-11 min-w-max px-4">
                        {cohort?.badge ?? `รุ่น ${row.cohortCode}`}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                {preview.cohorts.map((row) => (
                  <TabsContent key={row.groupId} value={row.groupId} className="pt-3">
                    <div className="flex max-h-[24rem] flex-col gap-2 overflow-y-auto rounded-md border bg-muted/30 p-4">
                      <p className="break-words font-semibold">{row.emailPreview.subject}</p>
                      <p className="whitespace-pre-wrap break-words text-body-sm text-subtle-foreground">{row.emailPreview.body}</p>
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            </section>

            <Alert>
              <InfoIcon aria-hidden />
              <AlertDescription>
                เมื่อยืนยัน ระบบจะสร้างรายการเร่งด่วนหนึ่งรายการต่อรุ่น และเข้าคิวอีเมลแจ้งสมาชิกที่มียอดต้องจ่าย
                โดยใช้แม่แบบของแต่ละรุ่น อีเมลจะถูกส่งผ่านคิวแจ้งเตือนหลังสร้างรายการ
              </AlertDescription>
            </Alert>

            <div className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="outline"
                disabled={creating || Boolean(retryBatchId)}
                onClick={() => {
                  setPreview(null);
                  setStep("details");
                }}
              >
                <ArrowLeftIcon aria-hidden />
                กลับไปแก้ข้อมูล
              </Button>
              <Button
                type="button"
                disabled={creating || (hasEmptyCohort && !retryBatchId)}
                onClick={() => void handleConfirm()}
              >
                {creating && <LoaderCircleIcon className="animate-spin" aria-hidden />}
                {retryBatchId ? "ลองสร้างส่วนที่เหลืออีกครั้ง" : "ยืนยันสร้างรายการข้ามรุ่น"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>รายละเอียดรายการ</CardTitle>
        <p className="text-body-sm text-subtle-foreground">กรอกรายละเอียด แล้วตรวจยอดสมาชิกและตัวอย่างอีเมลก่อนยืนยัน</p>
      </CardHeader>
      <CardContent>
        <form onSubmit={handlePreview} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="batch-title">หัวข้อรายการ</Label>
            <Input id="batch-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="batch-reason">เหตุผล</Label>
            <Textarea id="batch-reason" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} required />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="batch-amount">จำนวนเงินต่อคน (฿)</Label>
              <Input
                id="batch-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={amountBaht}
                onChange={(event) => setAmountBaht(event.target.value)}
                className="font-money"
                required
              />
              <p className="text-caption text-subtle-foreground">ระบบคำนวณและบันทึกยอดเป็นสตางค์</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="batch-due-date">วันครบกำหนด</Label>
              <DateInput id="batch-due-date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} required />
            </div>
          </div>

          <fieldset className="flex flex-col gap-4">
            <legend className="font-medium">เลือกรุ่นที่ต้องการเก็บเงิน</legend>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setSelectedGroupIds(cohorts.map((cohort) => cohort.groupId))}>
                  เลือกทุกรุ่น
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedGroupIds([])}>
                  ล้างการเลือก
                </Button>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {cohorts.map((cohort) => {
                const checked = selectedGroupIds.includes(cohort.groupId);
                const checkboxId = `batch-cohort-${cohort.cohortCode}`;
                return (
                  <div key={cohort.groupId} className="flex min-h-11 items-center gap-4 rounded-md border px-4">
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      onCheckedChange={(value) => toggleCohort(cohort.groupId, value === true)}
                    />
                    <label htmlFor={checkboxId} className="flex min-h-11 flex-1 cursor-pointer items-center">
                      {cohort.badge}
                    </label>
                  </div>
                );
              })}
            </div>
            <p className="text-caption text-subtle-foreground">ค่าเริ่มต้นเลือกรุ่นที่เปิดใช้งานทั้งหมด รุ่นที่เก็บถาวรจะไม่แสดงในรายการ</p>
          </fieldset>

          <div className="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between">
            <Button nativeButton={false} type="button" variant="outline" render={<Link href="/admin/system/batches" />}>กลับรายการข้ามรุ่น</Button>
            <Button type="submit" disabled={loadingPreview || cohorts.length === 0}>
              {loadingPreview && <LoaderCircleIcon className="animate-spin" aria-hidden />}
              ตรวจสอบและไปขั้นยืนยัน
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
