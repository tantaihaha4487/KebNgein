"use client";

import { adminRegRosterImportDialogMessages as messages } from "@/i18n/messages/th/admin/admin";
import { formatMessage } from "@/i18n/format-message";


import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type RowError = { row: number; message: string };
type PlanRow = { row: number; studentId: string; fullName: string; statusCode: string; statusLabel: string | null };
type Preview = {
  program: string | null;
  entryYear: string | null;
  cohortCodes: string[];
  toCreate: PlanRow[];
  existing: PlanRow[];
  notEnrolled: PlanRow[];
};

function RosterTable({ rows, showStatus = false }: { rows: PlanRow[]; showStatus?: boolean }) {
  return (
    <div className="max-h-56 overflow-y-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{messages.studentId}</TableHead>
            <TableHead>{messages.name}</TableHead>
            {showStatus && <TableHead>{messages.copy}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.studentId}>
              <TableCell className="font-mono tabular-nums">{row.studentId}</TableCell>
              <TableCell>{row.fullName}</TableCell>
              {showStatus && <TableCell>{row.statusLabel ?? formatMessage(messages.text, { statusCode: `${row.statusCode}` })}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function RegRosterImportDialog() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [busy, setBusy] = useState(false);

  function reset() {
    setFile(null);
    setPreview(null);
    setErrors([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function send(intent: "preview" | "import", selected: File) {
    const formData = new FormData();
    formData.set("intent", intent);
    formData.set("file", selected);
    const res = await fetch("/api/admin/system/students/import-reg", { method: "POST", body: formData });
    const data = (await res.json()) as Record<string, unknown> & { ok?: boolean; errors?: RowError[] };
    if (!res.ok || !data.ok) {
      setPreview(null);
      setErrors(data.errors ?? [{ row: 0, message: messages.importMessage }]);
      return null;
    }
    return data;
  }

  async function handlePreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const selected = fileInputRef.current?.files?.[0];
    if (!selected) {
      toast.error(messages.errorToast);
      return;
    }
    setBusy(true);
    setErrors([]);
    try {
      const data = await send("preview", selected);
      if (data) {
        setFile(selected);
        setPreview(data as unknown as Preview);
      }
    } catch {
      setErrors([{ row: 0, message: messages.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    if (!file) return;
    setBusy(true);
    setErrors([]);
    try {
      const data = await send("import", file);
      if (!data) return;
      const created = Number(data.created ?? 0);
      const existing = Number(data.existing ?? 0);
      toast.success(
        existing > (preview?.existing.length ?? 0)
          ? formatMessage(messages.successToast, { created: `${created}`, value2: `${existing - (preview?.existing.length ?? 0)}` })
          : formatMessage(messages.successToast2, { created: `${created}` })
      );
      setOpen(false);
      reset();
      router.refresh();
    } catch {
      setErrors([{ row: 0, message: messages.importMessage2 }]);
    } finally {
      setBusy(false);
    }
  }

  const cohortText = preview?.cohortCodes.length ? formatMessage(messages.cohortText, { cohortCodes: `${preview.cohortCodes.join(", ")}` }) : null;
  const summary = preview
    ? [preview.program, preview.entryYear ? formatMessage(messages.summary, { entryYear: `${preview.entryYear}` }) : null, cohortText].filter(Boolean).join(" · ")
    : "";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>{messages.import}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{messages.import2}</DialogTitle>
          <DialogDescription>
            <span className="block">{messages.copy2}</span>
            <span className="block">{messages.add}</span>
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <form onSubmit={handlePreview} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="reg-roster-file">{messages.copy3}</Label>
              <Input
                id="reg-roster-file"
                ref={fileInputRef}
                type="file"
                accept=".doc,.rtf,application/msword,application/rtf,text/rtf"
                required
              />
            </div>
            {errors.length > 0 && <ErrorTable errors={errors} />}
            <DialogFooter>
              <Button type="submit" className="w-full" disabled={busy}>{messages.view}</Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {summary && <p className="text-body-sm text-muted-foreground">{summary}</p>}
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border p-3">
                <dt className="text-caption text-muted-foreground">{messages.copy4}</dt>
                <dd className="text-h3 tabular-nums">{preview.toCreate.length}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-caption text-muted-foreground">{messages.copy5}</dt>
                <dd className="text-h3 tabular-nums">{preview.existing.length}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-caption text-muted-foreground">{messages.copy6}</dt>
                <dd className="text-h3 tabular-nums">{preview.notEnrolled.length}</dd>
              </div>
            </dl>

            {preview.toCreate.length > 0 ? (
              <RosterTable rows={preview.toCreate} />
            ) : (
              <p className="text-body-sm">{messages.empty}</p>
            )}

            {preview.notEnrolled.length > 0 && (
              <details className="flex flex-col gap-2">
                <summary className="cursor-pointer text-body-sm font-medium">{messages.copy7}{preview.notEnrolled.length}{messages.copy8}</summary>
                <div className="mt-2">
                  <RosterTable rows={preview.notEnrolled} showStatus />
                </div>
              </details>
            )}
            {preview.existing.length > 0 && (
              <details className="flex flex-col gap-2">
                <summary className="cursor-pointer text-body-sm font-medium">{messages.copy7}{preview.existing.length}{messages.copy9}</summary>
                <div className="mt-2">
                  <RosterTable rows={preview.existing} />
                </div>
              </details>
            )}

            {errors.length > 0 && <ErrorTable errors={errors} />}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={reset} disabled={busy}>{messages.select}</Button>
              <Button type="button" onClick={handleImport} disabled={busy || preview.toCreate.length === 0}>{messages.import3}{preview.toCreate.length}{messages.copy10}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ErrorTable({ errors }: { errors: RowError[] }) {
  return (
    <div className="max-h-48 overflow-y-auto rounded-lg border" role="alert">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{messages.copy11}</TableHead>
            <TableHead>{messages.copy12}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {errors.map((err, i) => (
            <TableRow key={i}>
              <TableCell>{err.row || "-"}</TableCell>
              <TableCell className="text-destructive">{err.message}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
