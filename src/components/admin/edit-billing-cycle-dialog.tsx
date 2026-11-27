import { adminEditBillingCycleDialogMessages as messages } from "@/i18n/messages/th/admin/admin";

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
import { satangToBaht } from "@/lib/validation/amount";

export function EditBillingCycleDialog({
  billingCycleId,
  cohortCode,
  name,
  collectionTitleTemplate,
  amountSatang,
  intervalDays,
  dueInDays,
  description,
}: {
  billingCycleId: string;
  cohortCode: string;
  name: string;
  collectionTitleTemplate: string;
  amountSatang: number;
  intervalDays: number;
  dueInDays: number;
  description: string | null;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>{messages.edit}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{messages.copy}</DialogTitle>
          <DialogDescription>{messages.copy2}</DialogDescription>
        </DialogHeader>
        <form
          action={`/api/admin/${cohortCode}/billing-cycles/${billingCycleId}`}
          method="POST"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-name-${billingCycleId}`}>{messages.copy3}</Label>
            <Input id={`edit-cycle-name-${billingCycleId}`} name="name" defaultValue={name} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-title-template-${billingCycleId}`}>{messages.copy4}</Label>
            <Input
              id={`edit-cycle-title-template-${billingCycleId}`}
              name="collectionTitleTemplate"
              defaultValue={collectionTitleTemplate}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-amount-${billingCycleId}`}>{messages.copy5}</Label>
            <Input
              id={`edit-cycle-amount-${billingCycleId}`}
              name="amountBaht"
              type="number"
              step="0.01"
              min="0.01"
              defaultValue={satangToBaht(amountSatang)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`edit-cycle-interval-${billingCycleId}`}>{messages.copy6}</Label>
              <Input
                id={`edit-cycle-interval-${billingCycleId}`}
                name="intervalDays"
                type="number"
                step="1"
                min="1"
                defaultValue={intervalDays}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`edit-cycle-due-in-days-${billingCycleId}`}>{messages.copy7}</Label>
              <Input
                id={`edit-cycle-due-in-days-${billingCycleId}`}
                name="dueInDays"
                type="number"
                step="1"
                min="1"
                defaultValue={dueInDays}
                required
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`edit-cycle-description-${billingCycleId}`}>{messages.copy8}</Label>
            <Textarea
              id={`edit-cycle-description-${billingCycleId}`}
              name="description"
              rows={2}
              defaultValue={description ?? ""}
            />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full">{messages.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
