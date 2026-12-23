"use client";

import type { ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDaysIcon, CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { cn } from "@/lib/utils";

type DateRange = { from: string; to: string };
type Preset = DateRange & { label: string };

type Props = DateRange & {
  search: string;
  cohort: string;
  cohorts: Array<{ id: string; cohortCode: string; label: string; nickname?: string | null }>;
  hasFilters: boolean;
  dateHelp: string;
  presets: Preset[];
  onSearch: (value: string) => void;
  onCohort: (value: string) => void;
  onDates: (values: Partial<DateRange>) => void;
  onReset: () => void;
  children: ReactNode;
};

const thaiDate = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
  timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric",
});

function shortDate(value: string) {
  const date = new Date(`${value}T12:00:00+07:00`);
  return Number.isNaN(date.getTime()) ? value : thaiDate.format(date);
}

export function SystemAuditLogFilterToolbar({
  search, cohort, cohorts, from, to, hasFilters, dateHelp, presets,
  onSearch, onCohort, onDates, onReset, children,
}: Props) {
  const activePreset = presets.find((preset) => from === preset.from && to === preset.to);
  const hasDates = Boolean(from || to);
  const selectedRange = (
    from && to ? messages.dateRangeBetween(shortDate(from), shortDate(to)) :
    from ? messages.dateRangeFrom(shortDate(from)) :
    to ? messages.dateRangeTo(shortDate(to)) : messages.dateRange
  );
  const dateSummary = activePreset?.label ?? selectedRange;

  return <section aria-label={messages.filters} className="min-w-0 rounded-lg border border-border bg-card">
    <div className="grid grid-cols-2 items-center gap-2 px-2.5 py-2.5 @lg/page:flex @lg/page:px-3">
      <div className="relative col-span-2 min-w-0 flex-1">
        <SearchIcon aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 m-auto size-4 text-subtle-foreground" />
        <Input aria-label={messages.search} aria-describedby="audit-log-visible-search-help" placeholder={messages.searchPlaceholder}
          className="pl-8 @lg/page:h-9 @lg/page:py-1"
          value={search} onChange={(event) => onSearch(event.currentTarget.value)} />
      </div>
      <select aria-label={messages.cohort}
        className="h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring @lg/page:h-9 @lg/page:max-w-40 @lg/page:text-body-sm"
        value={cohort} onChange={(event) => onCohort(event.currentTarget.value)}>
        <option value="all">{messages.allCohorts}</option>
        <option value="system">{messages.systemOnly}</option>
        {cohorts.map((entry) => <option key={entry.id} value={entry.cohortCode}>{entry.label}</option>)}
      </select>
      <Popover.Root>
        <Popover.Trigger render={<Button type="button" variant={hasDates ? "primary-soft" : "outline"} size="sm"
          className="h-11 min-w-0 justify-between px-2.5 @lg/page:h-9 @lg/page:max-w-56" />}
          aria-label={hasDates ? `${messages.dateRange}: ${dateSummary}` : messages.dateRange}>
          <CalendarDaysIcon aria-hidden /><span className="truncate">{dateSummary}</span><ChevronDownIcon aria-hidden className="size-3.5" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner align="end" sideOffset={6} collisionPadding={12} className="z-50">
            <Popover.Popup className="grid max-h-[var(--available-height)] w-[min(22rem,calc(100vw-1.5rem))] gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md outline-none">
              <Popover.Title className="text-body-sm font-semibold">{messages.dateRangeThai}</Popover.Title>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={messages.datePresets}>
                {presets.map(({ label, from: start, to: end }) => {
                  const active = from === start && to === end;
                  return <Button key={label} type="button" size="sm" variant="outline" aria-pressed={active}
                    className={cn("rounded-[4px] px-2.5", active && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15")}
                    onClick={() => onDates(active ? { from: "", to: "" } : { from: start, to: end })}>{active && <CheckIcon aria-hidden />}{label}</Button>;
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-caption font-medium">{messages.from}<Input type="date" value={from} onChange={(event) => onDates({ from: event.currentTarget.value })} /></label>
                <label className="flex min-w-0 flex-col gap-1 text-caption font-medium">{messages.to}<Input type="date" value={to} onChange={(event) => onDates({ to: event.currentTarget.value })} /></label>
              </div>
              {hasDates && <p className="text-caption text-foreground">{messages.selectedDateRange}: {selectedRange}</p>}
              <Popover.Description className="text-caption text-subtle-foreground">{dateHelp}</Popover.Description>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {hasFilters && <Button type="button" variant="ghost" size="sm"
        className="col-span-2 h-11 justify-self-end px-2.5 @lg/page:h-9" onClick={onReset}>{messages.clear}</Button>}
    </div>
    <p id="audit-log-visible-search-help" className={((Boolean(search.trim()) && !from && !to) || Boolean(from) !== Boolean(to)) ? "px-3 pb-2 text-caption text-subtle-foreground" : "sr-only"}>{dateHelp}</p>
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-t border-border px-2.5 py-2 @lg/page:px-3"
      role="group" aria-label={messages.categories}>
      <span aria-hidden className="mr-1 text-caption font-medium text-subtle-foreground">{messages.categoryShort}</span>
      {children}
    </div>
  </section>;
}
