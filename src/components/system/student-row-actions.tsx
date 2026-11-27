"use client";

import { systemStudentRowActionsMessages as messages } from "@/i18n/messages/th/admin/system";
import { formatMessage } from "@/i18n/format-message";


import { useRef, useState } from "react";
import { ChevronDownIcon, EllipsisIcon } from "lucide-react";
import { EditStudentDialog } from "@/components/admin/edit-student-dialog";
import { ToggleStudentStatusDialog } from "@/components/admin/toggle-student-status-dialog";
import { MoveStudentDialog } from "@/components/system/move-student-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { StudentRecordStatus } from "@/lib/constants";
import type { CohortAdminRow } from "@/components/system/cohort-manager";

export function StudentRowActions({
  studentRecordId,
  studentId,
  fullName,
  nickname,
  rosterEmail,
  status,
  currentGroupId,
  cohorts,
}: {
  studentRecordId: string;
  studentId: string;
  fullName: string;
  nickname: string | null;
  rosterEmail: string | null;
  status: StudentRecordStatus;
  currentGroupId: string;
  cohorts: CohortAdminRow[];
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const manageButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = () => manageButtonRef.current;
  const canMove = cohorts.some((cohort) => cohort.status === "active" && cohort.id !== currentGroupId);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button ref={manageButtonRef} variant="outline" className="min-h-11 w-full justify-between" aria-label={formatMessage(messages.ariaLabel, { fullName: `${fullName}` })} />}>
          <span className="flex items-center gap-2"><EllipsisIcon aria-hidden />{messages.copy}</span>
          <ChevronDownIcon aria-hidden className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem className="min-h-11" onClick={() => setEditOpen(true)}>{messages.edit}</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11" onClick={() => setStatusOpen(true)}>
            {status === "disabled" ? messages.text : messages.close}
          </DropdownMenuItem>
          <DropdownMenuItem className="min-h-11" disabled={!canMove} onClick={() => setMoveOpen(true)}>{messages.copy2}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <EditStudentDialog
        studentRecordId={studentRecordId}
        studentId={studentId}
        fullName={fullName}
        nickname={nickname}
        rosterEmail={rosterEmail}
        status={status}
        hideTrigger
        open={editOpen}
        onOpenChange={setEditOpen}
        finalFocus={restoreFocus}
      />
      <ToggleStudentStatusDialog
        studentRecordId={studentRecordId}
        fullName={fullName}
        status={status}
        hideTrigger
        open={statusOpen}
        onOpenChange={setStatusOpen}
        finalFocus={restoreFocus}
      />
      <MoveStudentDialog
        studentRecordId={studentRecordId}
        studentName={fullName}
        currentGroupId={currentGroupId}
        cohorts={cohorts}
        hideTrigger
        open={moveOpen}
        onOpenChange={setMoveOpen}
        finalFocus={restoreFocus}
      />
    </>
  );
}
