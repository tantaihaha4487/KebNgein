"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";

const thaiDateFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", dateStyle: "full" });

/** "2026-10-20" → "วันอังคารที่ 20 ตุลาคม พ.ศ. 2569"; empty for anything that is not a full date. */
export function formatThaiDateInputValue(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : thaiDateFormatter.format(date);
}

/**
 * A native date picker follows the browser's locale (often "10/20/2026"), which members can't
 * read at a glance — so the chosen date is restated underneath in Thai with the Buddhist year.
 * Works controlled (`value`) or uncontrolled (`defaultValue`, e.g. inside a plain server form).
 */
export function DateInput({ id, value, defaultValue, onChange, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const [uncontrolled, setUncontrolled] = React.useState(String(defaultValue ?? ""));
  const current = value === undefined ? uncontrolled : String(value);
  const hint = formatThaiDateInputValue(current);
  const hintId = id ? `${id}-thai` : undefined;

  return (
    <>
      <Input
        id={id}
        type="date"
        lang="th"
        value={value}
        defaultValue={defaultValue}
        aria-describedby={hint ? hintId : undefined}
        onChange={(event) => {
          if (value === undefined) setUncontrolled(event.target.value);
          onChange?.(event);
        }}
        {...props}
      />
      {hint && <p id={hintId} className="text-caption text-subtle-foreground">{hint}</p>}
    </>
  );
}
