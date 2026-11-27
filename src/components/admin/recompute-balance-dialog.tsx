import { adminRecomputeBalanceDialogMessages as messages } from "@/i18n/messages/th/admin/admin";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function RecomputeBalanceDialog({
  userId,
  userName,
  cohortCode,
}: {
  userId: string;
  userName: string;
  cohortCode: string;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" />}>{messages.copy}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{messages.copy2}{userName}{messages.copy3}</AlertDialogTitle>
          <AlertDialogDescription>{messages.copy4}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{messages.cancel}</AlertDialogCancel>
          <form
            action={`/api/admin/${cohortCode}/members/${userId}/recompute-balance`}
            method="POST"
          >
            <AlertDialogAction type="submit">{messages.confirm}</AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
