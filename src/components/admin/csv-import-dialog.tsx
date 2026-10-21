"use client";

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

export function CsvImportDialog({ initialOpen = false }: { initialOpen?: boolean }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(initialOpen);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      toast.error("กรุณาเลือกไฟล์ CSV");
      return;
    }

    setSubmitting(true);
    setErrors([]);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const res = await fetch("/api/admin/system/students/import", { method: "POST", body: formData });
      const data = (await res.json()) as { ok?: boolean; count?: number; errors?: RowError[] };

      if (!res.ok || !data.ok) {
        setErrors(data.errors ?? [{ row: 0, message: "นำเข้าไม่สำเร็จ" }]);
        return;
      }

      toast.success(`นำเข้านักศึกษาสำเร็จ ${data.count} รายการ`);
      setOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      router.refresh();
    } catch {
      setErrors([{ row: 0, message: "นำเข้าไม่สำเร็จ กรุณาลองใหม่" }]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setErrors([]);
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>นำเข้า CSV</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>นำเข้ารายชื่อนักศึกษาจาก CSV</DialogTitle>
          <DialogDescription>
            <span className="block">ต้องมี studentId, fullName; nickname และ email ไม่บังคับ</span>
            <span className="block">มีแถวผิดพลาดจะไม่รับทั้งไฟล์ · ไม่เกิน 2 MB และ 10,000 รายการต่อครั้ง</span>
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="csv-file">ไฟล์ CSV</Label>
            <Input id="csv-file" ref={fileInputRef} type="file" accept=".csv,text/csv" required />
          </div>

          {errors.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>แถว</TableHead>
                    <TableHead>ข้อผิดพลาด</TableHead>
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
          )}

          <DialogFooter>
            <Button type="submit" className="w-full" disabled={submitting}>
              นำเข้าไฟล์
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
