import { adminAdjustBalanceDialogMessages as messages } from "@/i18n/messages/th/admin/admin";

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
import { Textarea } from "@/components/ui/textarea";

export function AdjustBalanceDialog({ userId, userName, cohortCode }: { userId: string; userName: string; cohortCode: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>{messages.copy}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{messages.copy2}{userName}</DialogTitle>
          <DialogDescription>{messages.copy3}</DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/${cohortCode}/members/${userId}/adjust-balance`} method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`amount-${userId}`}>{messages.copy4}</Label>
            <Input id={`amount-${userId}`} name="amountBaht" type="number" step="0.01" required placeholder={messages.placeholder} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${userId}`}>{messages.reason}</Label>
            <Textarea id={`reason-${userId}`} name="reason" required placeholder={messages.placeholder2} />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">{messages.confirm}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
