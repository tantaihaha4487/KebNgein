import { Alert, AlertDescription } from "@/components/ui/alert";

export function LockedBatchNotice() {
  return (
    <Alert className="border-info/30 bg-info/[0.08]">
      <AlertDescription className="text-info-foreground">
        รายการนี้สร้างโดย Super admin — แก้ไขหรือยกเลิกได้เฉพาะ Super admin
      </AlertDescription>
    </Alert>
  );
}
