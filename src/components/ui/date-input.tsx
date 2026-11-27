"use client";

import { uiDateInputMessages as messages } from "@/i18n/messages/th/common/ui";


import * as React from "react";
import { TIMEZONE } from "@/lib/constants";
import { cn } from "@/lib/utils";

type DateParts = { year: number; month: number; day: number };
type DatePart = keyof DateParts;

const EMPTY_DATE: DateParts = { year: 0, month: 0, day: 0 };
const DATE_RANGE_ERROR = messages.dATERANGEERROR;
const THAI_MONTHS = [
  messages.tHAIMONTHS,
  messages.tHAIMONTHS2,
  messages.tHAIMONTHS3,
  messages.tHAIMONTHS4,
  messages.tHAIMONTHS5,
  messages.tHAIMONTHS6,
  messages.tHAIMONTHS7,
  messages.tHAIMONTHS8,
  messages.tHAIMONTHS9,
  messages.tHAIMONTHS10,
  messages.tHAIMONTHS11,
  messages.tHAIMONTHS12,
];
const thaiDateFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: TIMEZONE,
  dateStyle: "full",
});

function parseIsoDate(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (
    parts.month < 1 || parts.month > 12 ||
    parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month)
  ) return null;

  return parts;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toIsoDate(parts: DateParts): string {
  if (!parts.year || !parts.month || !parts.day) return "";
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function readBound(value: React.ComponentProps<"input">["min"]): DateParts | null {
  return typeof value === "string" ? parseIsoDate(value) : null;
}

function isWithinBounds(value: string, min: string, max: string): boolean {
  return (!min || value >= min) && (!max || value <= max);
}

/** "2026-10-20" → "วันอังคารที่ 20 ตุลาคม พ.ศ. 2569"; empty for an invalid date. */
export function formatThaiDateInputValue(value: string): string {
  const parts = parseIsoDate(value);
  if (!parts) return "";
  // Treat YYYY-MM-DD as a Bangkok calendar date, not a timestamp in the browser's zone.
  return thaiDateFormatter.format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12)));
}

function createChangeEvent(input: HTMLInputElement): React.ChangeEvent<HTMLInputElement> {
  const nativeEvent = new Event("change", { bubbles: true });
  return {
    bubbles: true,
    cancelable: false,
    currentTarget: input,
    defaultPrevented: false,
    eventPhase: Event.AT_TARGET,
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
    isTrusted: false,
    nativeEvent,
    persist: () => undefined,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    target: input,
    timeStamp: Date.now(),
    type: "change",
  } as React.ChangeEvent<HTMLInputElement>;
}

/**
 * Date-only values are exposed to callers and forms as YYYY-MM-DD. Three native selects
 * keep the visible date readable in Thai on every browser locale while retaining keyboard,
 * screen-reader, and mobile picker support.
 */
export function DateInput({
  id,
  name,
  value,
  defaultValue,
  onChange,
  min,
  max,
  required,
  disabled,
  className,
  form,
  autoFocus,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...selectProps
}: Omit<React.ComponentProps<"input">, "type">) {
  const initialValue = String(value ?? defaultValue ?? "");
  const [parts, setParts] = React.useState<DateParts>(() => parseIsoDate(initialValue) ?? EMPTY_DATE);
  const daySelectRef = React.useRef<HTMLSelectElement>(null);
  const canonicalInputRef = React.useRef<HTMLInputElement>(null);
  const lastPropValueRef = React.useRef(value);
  const lastEmittedValueRef = React.useRef<string | null>(null);

  const minValue = typeof min === "string" ? min : "";
  const maxValue = typeof max === "string" ? max : "";
  const minParts = readBound(min);
  const maxParts = readBound(max);
  const current = toIsoDate(parts);
  const dateOutsideBounds = Boolean(current) && !isWithinBounds(current, minValue, maxValue);
  const dateError = dateOutsideBounds ? DATE_RANGE_ERROR : "";
  const hint = formatThaiDateInputValue(current);
  const hintId = id ? `${id}-thai` : undefined;
  const descriptionIds = [ariaDescribedBy, hint ? hintId : dateError ? hintId : undefined]
    .filter(Boolean)
    .join(" ") || undefined;
  const dayId = id;
  const monthId = id ? `${id}-month` : undefined;
  const yearId = id ? `${id}-year` : undefined;
  const selectClassName = cn(
    "h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:border-input disabled:bg-secondary disabled:opacity-40 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/10 md:text-sm dark:bg-input/30",
    className
  );
  const selectAttributes = selectProps as unknown as React.SelectHTMLAttributes<HTMLSelectElement>;

  React.useEffect(() => {
    if (value === undefined || Object.is(value, lastPropValueRef.current)) return;
    const nextValue = String(value ?? "");
    if (nextValue !== lastEmittedValueRef.current) {
      setParts(parseIsoDate(nextValue) ?? EMPTY_DATE);
    }
    lastPropValueRef.current = value;
    lastEmittedValueRef.current = null;
  }, [value]);

  React.useEffect(() => {
    daySelectRef.current?.setCustomValidity(dateError);
  }, [dateError]);

  const selectedYear = parts.year || 0;
  const selectedMonth = parts.month || 0;
  const minYear = minParts?.year ?? 1900;
  const maxYear = maxParts?.year ?? 2100;
  const years = Array.from({ length: Math.max(0, maxYear - minYear + 1) }, (_, index) => minYear + index);
  if (parts.year && !years.includes(parts.year)) years.push(parts.year);
  years.sort((a, b) => a - b);

  const months = THAI_MONTHS.map((label, index) => ({ value: index + 1, label })).filter(({ value: month }) => {
    if (selectedYear && minParts?.year === selectedYear && month < minParts.month) return false;
    if (selectedYear && maxParts?.year === selectedYear && month > maxParts.month) return false;
    return true;
  });
  if (selectedMonth && !months.some(({ value: month }) => month === selectedMonth)) {
    months.push({ value: selectedMonth, label: THAI_MONTHS[selectedMonth - 1] ?? "" });
  }
  months.sort((a, b) => a.value - b.value);

  const maxDay = selectedYear && selectedMonth ? daysInMonth(selectedYear, selectedMonth) : 31;
  const dayOptions = Array.from({ length: maxDay }, (_, index) => index + 1).filter((day) => {
    if (selectedYear && selectedMonth && minParts?.year === selectedYear && minParts.month === selectedMonth && day < minParts.day) return false;
    if (selectedYear && selectedMonth && maxParts?.year === selectedYear && maxParts.month === selectedMonth && day > maxParts.day) return false;
    return true;
  });
  if (parts.day && !dayOptions.includes(parts.day)) dayOptions.push(parts.day);
  dayOptions.sort((a, b) => a - b);

  function updatePart(part: DatePart, rawValue: string) {
    const nextValue = rawValue === "" ? 0 : Number(rawValue);
    const nextParts = { ...parts, [part]: nextValue };

    if (nextParts.year && nextParts.month && nextParts.day) {
      nextParts.day = Math.min(nextParts.day, daysInMonth(nextParts.year, nextParts.month));
      if (minParts?.year === nextParts.year && minParts.month === nextParts.month) {
        nextParts.day = Math.max(nextParts.day, minParts.day);
      }
      if (maxParts?.year === nextParts.year && maxParts.month === nextParts.month) {
        nextParts.day = Math.min(nextParts.day, maxParts.day);
      }
    }

    setParts(nextParts);
    const nextIsoValue = toIsoDate(nextParts);
    daySelectRef.current?.setCustomValidity(
      nextIsoValue && !isWithinBounds(nextIsoValue, minValue, maxValue) ? DATE_RANGE_ERROR : ""
    );
    if (canonicalInputRef.current) canonicalInputRef.current.value = nextIsoValue;
    lastEmittedValueRef.current = nextIsoValue;
    if (canonicalInputRef.current) onChange?.(createChangeEvent(canonicalInputRef.current));
  }

  const computedAriaInvalid = Boolean(ariaInvalid) || Boolean(dateError);
  const dayLabel = selectProps["aria-label"] ?? (id ? undefined : messages.dayLabel);

  return (
    <>
      <fieldset data-date-input className="m-0 min-w-0 border-0 p-0">
        <legend className="sr-only">{messages.date}</legend>
        <div className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] gap-2">
          <select
            {...selectAttributes}
            ref={daySelectRef}
            id={dayId}
            form={form}
            autoFocus={autoFocus}
            value={parts.day ? String(parts.day).padStart(2, "0") : ""}
            required={required}
            disabled={disabled}
            aria-label={dayLabel}
            aria-describedby={descriptionIds}
            aria-invalid={computedAriaInvalid || undefined}
            data-date-part="day"
            className={selectClassName}
            onChange={(event) => updatePart("day", event.target.value)}
          >
            <option value="">{messages.dayLabel}</option>
            {dayOptions.map((day) => (
              <option key={day} value={String(day).padStart(2, "0")}>{day}</option>
            ))}
          </select>

          <select
            {...selectAttributes}
            id={monthId}
            form={form}
            value={parts.month ? String(parts.month).padStart(2, "0") : ""}
            required={required}
            disabled={disabled}
            aria-label={messages.ariaLabel}
            aria-describedby={descriptionIds}
            aria-invalid={computedAriaInvalid || undefined}
            data-date-part="month"
            className={selectClassName}
            onChange={(event) => updatePart("month", event.target.value)}
          >
            <option value="">{messages.ariaLabel}</option>
            {months.map(({ value: month, label }) => (
              <option key={month} value={String(month).padStart(2, "0")}>{label}</option>
            ))}
          </select>

          <select
            {...selectAttributes}
            id={yearId}
            form={form}
            value={parts.year ? String(parts.year) : ""}
            required={required}
            disabled={disabled}
            aria-label={messages.ariaLabel2}
            aria-describedby={descriptionIds}
            aria-invalid={computedAriaInvalid || undefined}
            data-date-part="year"
            className={selectClassName}
            onChange={(event) => updatePart("year", event.target.value)}
          >
            <option value="">{messages.ariaLabel2}</option>
            {years.map((year) => (
              <option key={year} value={String(year)}>{year + 543}</option>
            ))}
          </select>
        </div>
      </fieldset>

      <input
        ref={canonicalInputRef}
        type="hidden"
        id={id ? `${id}-value` : undefined}
        name={name}
        form={form}
        value={current}
        disabled={disabled}
        readOnly
      />

      {(hint || dateError) && (
        <p id={hintId} className={cn("text-caption", dateError ? "text-destructive" : "text-subtle-foreground")}>
          {dateError || hint}
        </p>
      )}
    </>
  );
}
