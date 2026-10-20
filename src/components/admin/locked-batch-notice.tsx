import { Alert, AlertDescription } from "@/components/ui/alert";
import { LockKeyholeIcon } from "lucide-react";

export function LockedBatchNotice() {
  return (
    <Alert className="border-info/30 bg-info/[0.08] px-4 py-3">
      <LockKeyholeIcon className="size-4 text-info-foreground" aria-hidden />
      <AlertDescription className="text-info-foreground">
        <span className="font-medium">รายการจาก Super admin</span>
        <span className="mt-1 block">แก้ไขหรือยกเลิกได้เฉพาะ Super admin</span>
      </AlertDescription>
    </Alert>
  );
}
