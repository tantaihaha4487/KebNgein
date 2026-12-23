"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BellIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CircleHelpIcon, ClipboardIcon,
  LandmarkIcon, LayersIcon, ReceiptTextIcon, Settings2Icon,
  ShieldCheckIcon, UsersIcon, ZapIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { StatusActionRow } from "@/components/ui/status-action-row";
import { SystemAuditLogFilterToolbar } from "./system-audit-log-filter-toolbar";
import { Badge } from "@/components/ui/badge";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { systemAuditLogApiMessages as apiMessages } from "@/i18n/messages/th/admin/system-audit-log-api";
import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { auditActionLabel, auditMetadataFields, auditRelatedRecord, type AuditDetailField } from "@/lib/audit/system-log-display";
import { cn } from "@/lib/utils";

type GroupId = "finance" | "billing" | "members" | "admin" | "settings" | "notifications";
type AuditItem = {
  id: string;
  createdAt: string | null;
  actor: { id?: string | null; name?: string | null; email?: string | null; system?: boolean } | null;
  actorEmail?: string | null;
  category: string;
  group?: { id?: string | null; cohortCode?: string | null; nickname?: string | null; label?: string | null } | null;
  groupId?: string | null;
  displayGroup?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  relatedName?: string | null;
  metadata?: unknown;
};
type AuditResponse = { items: AuditItem[]; page: number; limit: number; total: number; totalPages: number; cohorts?: Array<{ id: string; cohortCode: string; label: string; nickname?: string | null }> };

const GROUPS = ["finance", "billing", "members", "admin", "settings", "notifications"] as const satisfies readonly GroupId[];
const ICONS: Record<string, LucideIcon> = {
  finance: LandmarkIcon, billing: ReceiptTextIcon, members: UsersIcon,
  admin: ShieldCheckIcon, settings: Settings2Icon, notifications: BellIcon,
};
const ICON_TONES: Record<GroupId, string> = {
  finance: "text-blue-700 dark:text-blue-300", billing: "text-indigo-700 dark:text-indigo-300",
  members: "text-emerald-700 dark:text-emerald-300", admin: "text-violet-700 dark:text-violet-300",
  settings: "text-amber-800 dark:text-amber-300", notifications: "text-slate-700 dark:text-slate-300",
};
const TONES: Record<GroupId, { neutral: string; selected: string; badge: string }> = {
  finance: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200", badge: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200" },
  billing: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200", badge: "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200" },
  members: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200", badge: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" },
  admin: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200", badge: "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200" },
  settings: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200", badge: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200" },
  notifications: { neutral: "border-border bg-secondary/50 text-subtle-foreground", selected: "border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100", badge: "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100" },
};
function getGroup(item: AuditItem): GroupId | null {
  const explicit = item.displayGroup;
  if (explicit && GROUPS.includes(explicit as GroupId)) return explicit as GroupId;
  const category = item.category.toLowerCase();
  if (["payment", "balance", "treasury"].includes(category)) return "finance";
  if (["billing", "collection"].includes(category)) return "billing";
  if (["student_record", "onboarding"].includes(category)) return "members";
  if (["admin", "cohort", "auth"].includes(category)) return "admin";
  if (category === "settings") return "settings";
  if (["notification", "import_export"].includes(category)) return "notifications";
  return null;
}
function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(date);
}
function labelAction({ action, category }: AuditItem) { return auditActionLabel(category, action); }
function groupLabel(item: AuditItem) { return item.group?.label ?? item.group?.nickname ?? item.group?.cohortCode ?? messages.noGroup; }

function datePreset(days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(today.formatToParts(Date.now()).map(({ type, value }) => [type, value]));
  const to = `${parts.year}-${parts.month}-${parts.day}`;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}

export function SystemAuditLogExplorer() {
  return <Suspense fallback={<div className="rounded-lg border bg-card p-6 text-body-sm text-subtle-foreground" role="status">{messages.loading}</div>}><Explorer /></Suspense>;
}

function Explorer() {
  const params = useSearchParams();
  const queryKey = params.toString();
  const query = useMemo(() => new URLSearchParams(queryKey), [queryKey]);
  const rawGroups = query.get("groups");
  const selectedGroups = useMemo(() => rawGroups === null ? [] : rawGroups.split(",").filter((id): id is GroupId => GROUPS.includes(id as GroupId)), [rawGroups]);
  const cohort = query.get("cohort") ?? "all";
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  const page = Math.max(1, Number(query.get("page") ?? "1") || 1);
  const searchQuery = query.get("q") ?? "";
  const [searchDraft, setSearchDraft] = useState<{ key: string; value: string } | null>(null);
  const searchText = searchDraft?.key === searchQuery ? searchDraft.value : searchQuery;
  const pendingSearch = useRef<number | null>(null);
  const hasFilters = selectedGroups.length > 0 || cohort !== "all" || Boolean(searchQuery || searchText || from || to);
  const [resource, setResource] = useState<{ key: string; data: AuditResponse | null; error: { message: string; canRetry: boolean } | null }>({ key: "", data: null, error: null });
  const [retryVersion, setRetryVersion] = useState(0);
  const requestKey = `${queryKey}|${retryVersion}`;
  const loading = resource.key !== requestKey;
  const error = loading ? null : resource.error;
  const data = !loading && !error ? resource.data : null;
  const cohorts = resource.data?.cohorts ?? [];
  const [selectedItem, setSelectedItem] = useState<AuditItem | null>(null);

  const update = useCallback((patch: Record<string, string | null>, resetPage = true) => {
    // Native history synchronizes useSearchParams without a queued route navigation.
    // Read the live URL so a deferred search composes with the latest chip/date edit.
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    if (resetPage) url.searchParams.delete("page");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, []);

  const cancelSearch = useCallback(() => {
    if (pendingSearch.current !== null) window.clearTimeout(pendingSearch.current);
    pendingSearch.current = null;
  }, []);
  const changeSearch = (value: string) => {
    cancelSearch();
    const key = new URLSearchParams(window.location.search).get("q") ?? "";
    setSearchDraft({ key, value });
    if (value === key) return;
    const path = window.location.pathname;
    pendingSearch.current = window.setTimeout(() => {
      pendingSearch.current = null;
      if (window.location.pathname === path) update({ q: value || null });
    }, 300);
  };
  useEffect(() => {
    const onPopState = () => {
      cancelSearch();
      setSearchDraft(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      cancelSearch();
      window.removeEventListener("popstate", onPopState);
    };
  }, [cancelSearch]);

  useEffect(() => {
    const controller = new AbortController();
    const request = new URLSearchParams({ cohort, page: String(page), limit: "25" });
    if (selectedGroups.length > 0) request.set("groups", selectedGroups.join(","));
    if (searchQuery) request.set("q", searchQuery);
    if (from) request.set("from", from);
    if (to) request.set("to", to);
    void fetch(`/api/admin/system/logs?${request.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.ok) {
          const result = await response.json() as AuditResponse;
          if (!controller.signal.aborted) setResource({ key: requestKey, data: result, error: null });
          return;
        }
        const payload = await response.json().catch(() => null) as { error?: unknown } | null;
        const validation = response.status === 400 &&
          [apiMessages.invalidDate, apiMessages.reversedDates, apiMessages.dateRangeLimit, apiMessages.invalidSearch]
            .find((message) => message === payload?.error);
        const timedOut = response.status === 503 && payload?.error === apiMessages.searchTimedOut;
        if (!controller.signal.aborted) setResource((previous) => ({
          ...previous, key: requestKey, error: { message: validation || (timedOut ? apiMessages.searchTimedOut : messages.loadError), canRetry: !validation },
        }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setResource((previous) => ({
          ...previous, key: requestKey, error: { message: messages.loadError, canRetry: true },
        }));
      });
    return () => controller.abort();
  }, [selectedGroups, cohort, page, searchQuery, from, to, retryVersion, requestKey]);

  const toggleGroup = (id: GroupId) => {
    const current = (new URLSearchParams(window.location.search).get("groups") ?? "").split(",").filter((group) => GROUPS.includes(group as GroupId));
    const next = current.includes(id) ? current.filter((group) => group !== id) : [...current, id];
    update({ groups: next.length === 0 ? null : next.join(",") });
  };
  const reset = () => {
    cancelSearch();
    setSearchDraft(null);
    update({ groups: null, cohort: null, from: null, to: null, q: null });
  };
  const compactDateHelp = from && !to ? messages.dateHelpFrom : to && !from ? messages.dateHelpTo : messages.dateHelpSearch;
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, data?.totalPages ?? 1);
  const stats = [
    { icon: ZapIcon, label: messages.results, value: data?.total, scope: null },
    { icon: LayersIcon, label: messages.displayedRows, value: data?.items.length, scope: messages.statsPageOnly },
    { icon: Settings2Icon, label: messages.systemEvents, value: data?.items.filter((item) => item.groupId === null).length, scope: messages.statsPageOnly },
    { icon: ShieldCheckIcon, label: messages.adminEvents, value: data?.items.filter((item) => getGroup(item) === "admin").length, scope: messages.statsPageOnly },
  ];
  const related = selectedItem ? auditRelatedRecord(selectedItem) : null;
  const detailFields = selectedItem ? auditMetadataFields(selectedItem.metadata) : [];

  return <div className="flex min-w-0 flex-col gap-5">
    <dl aria-label={messages.stats} aria-live="polite" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border @xl/page:grid-cols-4">
      {stats.map(({ icon: Icon, label, value, scope }) => <div className="min-w-0 bg-card px-4 py-3" key={label}>
        <dt className="flex flex-wrap items-center gap-1.5 text-caption font-medium text-subtle-foreground"><Icon aria-hidden className="size-4 shrink-0 text-primary" />{label}{scope && <span className="rounded-[4px] bg-secondary px-1.5 py-0.5 text-caption text-subtle-foreground">{scope}</span>}</dt>
        <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"><span className="font-heading text-h3 tabular-nums text-foreground">{value?.toLocaleString("th-TH") ?? "—"}</span><span className="text-caption text-subtle-foreground">{messages.total}</span></dd>
      </div>)}
    </dl>

    <SystemAuditLogFilterToolbar
      search={searchText}
      cohort={cohort}
      cohorts={cohorts}
      from={from}
      to={to}
      hasFilters={hasFilters}
      dateHelp={compactDateHelp}
      presets={([[1, messages.dateToday], [7, messages.dateWeek], [30, messages.dateMonth]] as const)
        .map(([days, label]) => ({ ...datePreset(days), label }))}
      onSearch={changeSearch}
      onCohort={(value) => update({ cohort: value === "all" ? null : value })}
      onDates={(values) => update(values)}
      onReset={reset}>
      {messages.categoriesList.map((item) => {
        const id = item.id as GroupId;
        const active = selectedGroups.includes(id);
        const Icon = ICONS[id];
        return <button key={id} type="button" aria-label={`${messages.filterCategory}: ${item.label}`} aria-pressed={active} onClick={() => toggleGroup(id)} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-[4px] border px-2 py-1 @lg/page:min-h-8 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring", active ? TONES[id].selected : TONES[id].neutral)}>
          <Icon aria-hidden className={cn("size-4 shrink-0", ICON_TONES[id])} />
          <span>{item.label}</span>
          {active && <CheckIcon aria-hidden className="size-3.5 shrink-0" />}
        </button>;
      })}
    </SystemAuditLogFilterToolbar>

    <DataPanel title={messages.results}>
      {error ? <div className="flex min-h-32 flex-col items-center justify-center gap-3 p-6 text-center" role="alert"><p className="text-body-sm text-destructive">{error.message}</p>{error.canRetry && <Button variant="outline" onClick={() => setRetryVersion((value) => value + 1)}>{messages.retry}</Button>}</div> : loading && !data ? <div className="min-h-32 p-6 text-body-sm text-subtle-foreground" role="status">{messages.loading}</div> : !data?.items.length ? <div className="flex min-h-32 flex-col items-center justify-center gap-2 p-6 text-body-sm text-subtle-foreground">{total > 0 && page > pageCount ? <>{messages.pageOutOfRange}<Button variant="outline" size="sm" onClick={() => update({ page: null }, false)}>{messages.firstPage}</Button></> : messages.noResults}{hasFilters && <Button variant="outline" size="sm" onClick={reset}>{messages.clear}</Button>}</div> : <>
        <div className="hidden @xl/page:block">
          <Table>
            <TableHeader><TableRow><TableHead>{messages.action}</TableHead><TableHead>{messages.time}</TableHead><TableHead>{messages.category}</TableHead><TableHead>{messages.actor}</TableHead><TableHead>{messages.group}</TableHead><TableHead className="text-right">{messages.details}</TableHead></TableRow></TableHeader>
            <TableBody>{data.items.map((item) => <LogRow key={item.id} item={item} onOpen={setSelectedItem} />)}</TableBody>
          </Table>
        </div>
        <ul className="divide-y divide-border @xl/page:hidden" aria-label={messages.results}>{data.items.map((item) => <li key={item.id} className="flex min-w-0 flex-col gap-3 px-4 py-4 sm:px-5"><div className="flex min-w-0 items-start justify-between gap-3"><CategoryBadge item={item} /><time className="min-w-0 text-right text-caption tabular-nums text-subtle-foreground" dateTime={item.createdAt ?? undefined}>{formatTime(item.createdAt)}</time></div><div className="min-w-0"><p className="break-words text-body-sm font-medium text-foreground">{labelAction(item)}</p><div className="mt-1 break-all text-caption text-subtle-foreground"><Actor item={item} /></div></div><div className="flex min-w-0 items-center justify-between gap-3"><span className="truncate text-caption text-subtle-foreground">{groupLabel(item)}</span><Button variant="outline" size="sm" className="min-h-11 shrink-0" aria-label={`${messages.viewDetails} ${labelAction(item)}`} onClick={() => setSelectedItem(item)}>{messages.details}</Button></div></li>)}</ul>
        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"><p className="text-caption text-subtle-foreground">{messages.pageOf} {page.toLocaleString("th-TH")} {messages.of} {pageCount.toLocaleString("th-TH")} · {total.toLocaleString("th-TH")} {messages.total}</p><div className="flex items-center gap-2"><Button variant="outline" size="sm" className="min-h-11" disabled={page <= 1} aria-label={messages.previous} onClick={() => update({ page: String(page - 1) }, false)}><ChevronLeftIcon aria-hidden />{messages.previous}</Button><Button variant="outline" size="sm" className="min-h-11" disabled={page >= pageCount} aria-label={messages.next} onClick={() => update({ page: String(page + 1) }, false)}>{messages.next}<ChevronRightIcon aria-hidden /></Button></div></div>
      </>}
    </DataPanel>

    <Dialog open={selectedItem !== null} onOpenChange={(open) => { if (!open) setSelectedItem(null); }}>
      {selectedItem && <DialogContent className="gap-0 p-0 sm:max-w-xl" aria-label={messages.detailTitle}>
        <DialogHeader className="border-b border-border px-5 py-4 pr-12">
          <DialogTitle className="text-caption text-subtle-foreground">{messages.detailTitle}</DialogTitle>
          <p className="break-words font-heading text-h3">{labelAction(selectedItem)}</p>
          <DialogDescription className="sr-only">{messages.detailDescription}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Detail label={messages.actor} value={<Actor item={selectedItem} emphasize />} />
          <Detail label={messages.entity} value={<span className="font-medium">{related?.label ?? "—"}</span>} />
          <Detail label={messages.time} value={formatTime(selectedItem.createdAt)} />
          <Detail label={messages.group} value={groupLabel(selectedItem)} />
          <Detail label={messages.category} value={<CategoryBadge item={selectedItem} />} />
          <section aria-label={messages.details} className="min-w-0 sm:col-span-2">
            <p className="mb-2 text-caption font-medium text-foreground">{messages.details}</p>
            {detailFields.length ? <MetadataList fields={detailFields} /> : <p className="text-caption text-subtle-foreground">{messages.noMetadata}</p>}
          </section>
          <StatusActionRow className="sm:col-span-2"
            status={<Badge variant="secondary">{messages.readOnly}</Badge>}
            action={related?.href ? <Link href={related.href} data-slot="button" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>{messages.openRelated}</Link> : undefined}
          />
          <AuditReferences key={selectedItem.id} item={selectedItem} />
        </div>
      </DialogContent>}
    </Dialog>
  </div>;
}

function AuditReferences({ item }: { item: AuditItem }) {
  return <details className="group/reference min-w-0 border-t border-border pt-1 sm:col-span-2">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-1 text-caption font-medium text-subtle-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
      {messages.references}
      <ChevronDownIcon aria-hidden className="size-4 transition-transform group-open/reference:rotate-180" />
    </summary>
    <dl className="grid divide-y divide-border text-caption text-subtle-foreground">
      <ReferenceId label={messages.eventId} value={item.id} />
      {item.entityId && <ReferenceId label={messages.relatedId} value={item.entityId} />}
      <div className="min-w-0 py-2"><dt>{messages.actionCode}</dt><dd className="mt-0.5 break-all font-mono">{item.action}</dd></div>
    </dl>
  </details>;
}

function ReferenceId({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const copyLabel = messages.copyReference(label);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("error");
    }
  }
  return <div className="min-w-0 py-2">
    <dt>{label}</dt>
    <dd className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 select-text break-all font-mono">{value}</code>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={copyLabel} title={copyLabel} onClick={copy}>
        {state === "copied" ? <CheckIcon aria-hidden className="size-3.5" /> : <ClipboardIcon aria-hidden className="size-3.5" />}
      </Button>
    </dd>
    <dd role="status" className={cn(state === "idle" ? "sr-only" : "mt-0.5", state === "error" && "text-destructive")}>
      {state === "copied" ? messages.referenceCopied : state === "error" ? messages.referenceCopyFailed : ""}
    </dd>
  </div>;
}

function MetadataList({ fields }: { fields: AuditDetailField[] }) {
  return <dl className="grid gap-x-4 gap-y-2 rounded-md border border-border bg-secondary/40 p-3 sm:grid-cols-2">
    {fields.map(({ key, label, value }) => <div key={key} className={cn("min-w-0", typeof value !== "string" && "sm:col-span-2")}>
      <dt className="text-caption text-subtle-foreground">{label}</dt>
      <dd className="mt-1 break-words text-body-sm text-foreground">
        {typeof value === "string" ? value : <MetadataList fields={value} />}
      </dd>
    </div>)}
  </dl>;
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) { return <div className="min-w-0"><p className="text-caption text-subtle-foreground">{label}</p><div className="mt-1 break-words text-body-sm text-foreground">{value}</div></div>; }
function CategoryBadge({ item }: { item: AuditItem }) {
  const group = getGroup(item);
  const config = group ? messages.categoriesList.find((entry) => entry.id === group) : undefined;
  const Icon = group ? ICONS[group] : CircleHelpIcon;
  const tone = group ? TONES[group].badge : "border-border bg-secondary/50 text-subtle-foreground";
  return <Badge variant="outline" className={cn("h-7 max-w-full gap-1.5 rounded-[4px] px-2.5 font-medium", tone)}><Icon aria-hidden className={cn("size-3.5 shrink-0", group && ICON_TONES[group])} /><span className="truncate">{config?.label ?? messages.unknownCategory}</span></Badge>;
}
function Actor({ item, emphasize = false }: { item: AuditItem; emphasize?: boolean }) {
  const email = item.actor?.email ?? item.actorEmail;
  const name = item.actor?.name;
  return <><span className={cn("block break-words", emphasize && "font-medium")}>{item.actor?.system ? messages.systemActor : name ?? email ?? messages.unknownActor}</span>{!item.actor?.system && name && email && name !== email && <span className="block break-all text-caption text-subtle-foreground">{email}</span>}</>;
}
function LogRow({ item, onOpen }: { item: AuditItem; onOpen: (item: AuditItem) => void }) {
  return <TableRow><TableCell className="max-w-72 whitespace-normal font-medium">{labelAction(item)}</TableCell><TableCell className="text-caption tabular-nums text-subtle-foreground"><time dateTime={item.createdAt ?? undefined}>{formatTime(item.createdAt)}</time></TableCell><TableCell><CategoryBadge item={item} /></TableCell><TableCell className="max-w-52 whitespace-normal"><Actor item={item} /></TableCell><TableCell className="max-w-40 whitespace-normal text-subtle-foreground">{groupLabel(item)}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" className="min-h-11" aria-label={`${messages.viewDetails} ${labelAction(item)}`} onClick={() => onOpen(item)}>{messages.details}</Button></TableCell></TableRow>;
}
