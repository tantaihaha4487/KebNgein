"use client";

import { adminExportCsvDialogMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { buttonVariants, Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DEFAULT_EXPORT_FIELD_KEYS, EXPORT_FIELD_DEFINITIONS } from "@/lib/csv/export-payments";
import { cn } from "@/lib/utils";

export function ExportCsvDialog({ collectionId, cohortCode }: { collectionId: string; cohortCode: string }) {
  const [selected, setSelected] = useState<Set<string>>(new Set(DEFAULT_EXPORT_FIELD_KEYS));

  function toggle(key: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  const defaultFields = EXPORT_FIELD_DEFINITIONS.filter((f) => f.defaultSelected);
  const optionalFields = EXPORT_FIELD_DEFINITIONS.filter((f) => !f.defaultSelected);
  const hasSelectedFields = selected.size > 0;
  const exportHref = hasSelectedFields
    ? `/api/admin/${cohortCode}/collections/${collectionId}/export?fields=${[...selected].join(",")}`
    : undefined;

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>{messages.submit}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{messages.select}</DialogTitle>
          <DialogDescription>{messages.copy}</DialogDescription>
        </DialogHeader>

        <div className="flex max-h-80 flex-col gap-4 overflow-y-auto">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{messages.copy2}</p>
            {defaultFields.map((field) => (
              <label key={field.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.has(field.key)}
                  onCheckedChange={(checked) => toggle(field.key, checked === true)}
                />
                {field.label}
              </label>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{messages.copy3}</p>
            {optionalFields.map((field) => (
              <label key={field.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.has(field.key)}
                  onCheckedChange={(checked) => toggle(field.key, checked === true)}
                />
                {field.label}
              </label>
            ))}
          </div>
        </div>

        <DialogFooter>
          <a
            href={exportHref}
            aria-disabled={!hasSelectedFields ? "true" : undefined}
            tabIndex={hasSelectedFields ? undefined : -1}
            className={cn(
              buttonVariants(),
              "w-full",
              !hasSelectedFields && "pointer-events-none cursor-not-allowed opacity-40",
            )}
          >{messages.copy4}</a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
