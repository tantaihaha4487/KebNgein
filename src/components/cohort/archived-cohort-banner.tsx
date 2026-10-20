import { AlertTriangleIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function ArchivedCohortBanner({ status }: { status: "active" | "archived" }) {
  if (status !== "archived") return null;

  return (
    <Alert className="border-warning/40 bg-warning/[0.08]">
      <AlertTriangleIcon className="text-warning-foreground" aria-hidden />
      <AlertDescription className="text-warning-foreground">
        รุ่นนี้ปิดการใช้งานแล้ว — สร้างรายการเรียกเงินใหม่ไม่ได้ แต่ยังตรวจสลิปและเคลียร์ยอดค้างได้
      </AlertDescription>
    </Alert>
  );
}
