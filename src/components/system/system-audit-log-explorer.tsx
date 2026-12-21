"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BellIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CircleHelpIcon,
  LandmarkIcon, LayersIcon, ReceiptTextIcon, Settings2Icon,
  ShieldCheckIcon, UsersIcon, ZapIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { formatBahtWithUnit } from "@/lib/validation/amount";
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
  metadata?: unknown;
};
type AuditResponse = { items: AuditItem[]; page: number; limit: number; total: number; totalPages: number; cohorts?: Array<{ id: string; cohortCode: string; nickname?: string | null }> };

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
function safeMetadata(value: unknown, depth = 0): unknown {
  if (depth > 4) return "…";
  if (Array.isArray(value)) return value.slice(0, 30).map((entry) => safeMetadata(entry, depth + 1));
  if (!value || typeof value !== "object") {
    if (typeof value === "string") return value.slice(0, 500);
    return value;
  }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !/(secret|token|credential|raw|password|authorization|cookie|private|binary|bytes)/i.test(key))
    .slice(0, 40)
    .map(([key, child]) => [key.slice(0, 100), safeMetadata(child, depth + 1)]));
}
function labelAction({ action, category }: AuditItem) {
  const code = action.toLowerCase();
  const byCategory = `${category}:${code}`;
  const specific: Record<string, string> = messages.actionSpecific;
  const general: Record<string, string> = messages.actionLabels;
  if (Object.hasOwn(specific, byCategory)) return specific[byCategory];
  if (Object.hasOwn(specific, code)) return specific[code];
  if (Object.hasOwn(general, code)) return general[code];
  return messages.unknownAction;
}
function groupLabel(item: AuditItem) { return item.group?.label ?? item.group?.nickname ?? item.group?.cohortCode ?? messages.noGroup; }

function datePreset(days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(today.formatToParts(Date.now()).map(({ type, value }) => [type, value]));
  const to = `${parts.year}-${parts.month}-${parts.day}`;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}

function moneyLabel(item: AuditItem) {
  const metadata = item.metadata;
  if (!metadata || typeof metadata !== "object" || !("amountSatang" in metadata)) return null;
  const amount = metadata.amountSatang;
  return typeof amount === "number" && Number.isSafeInteger(amount) ? formatBahtWithUnit(amount) : null;
}

function relatedHref({ entityType, entityId, group }: AuditItem): string | null {
  if (!entityId || !/^[a-f\d]{24}$/i.test(entityId)) return null;
  if (entityType === "ProblemReport" || entityType === "problem_report") return `/admin/system/problem-reports/${entityId}`;
  const cohortCode = group?.cohortCode;
  if (!cohortCode || !/^\d{2}$/.test(cohortCode)) return null;
  if (entityType === "Payment") return `/admin/${cohortCode}/payments/${entityId}`;
  if (entityType === "Collection") return `/admin/${cohortCode}/collections/${entityId}`;
  return null;
}

export function SystemAuditLogExplorer() {
  return <Suspense fallback={<div className="rounded-lg border bg-card p-6 text-body-sm text-subtle-foreground" role="status">{messages.loading}</div>}><Explorer /></Suspense>;
}

function Explorer() {
  const router = useRouter();
  const pathname = usePathname();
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
  const [searchDraft, setSearchDraft] = useState({ key: searchQuery, value: searchQuery });
  const searchText = searchDraft.key === searchQuery ? searchDraft.value : searchQuery;
  const [resource, setResource] = useState<{ key: string; data: AuditResponse | null; error: boolean }>({ key: "", data: null, error: false });
  const [retryVersion, setRetryVersion] = useState(0);
  const requestKey = `${queryKey}|${retryVersion}`;
  const loading = resource.key !== requestKey;
  const error = !loading && resource.error;
  const data = !loading && !error ? resource.data : null;
  const cohorts = resource.data?.cohorts ?? [];
  const [selectedItem, setSelectedItem] = useState<AuditItem | null>(null);

  const update = useCallback((patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(queryKey);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    if (resetPage) next.delete("page");
    const suffix = next.toString();
    router.replace(`${pathname}${suffix ? `?${suffix}` : ""}`, { scroll: false });
  }, [pathname, queryKey, router]);

  useEffect(() => {
    if (searchText === searchQuery) return;
    const timer = window.setTimeout(() => update({ q: searchText || null }), 300);
    return () => window.clearTimeout(timer);
  }, [searchText, searchQuery, update]);

  useEffect(() => {
    const controller = new AbortController();
    const request = new URLSearchParams({ cohort, page: String(page), limit: "25" });
    if (selectedGroups.length > 0) request.set("groups", selectedGroups.join(","));
    if (searchQuery) request.set("q", searchQuery);
    if (from) request.set("from", from);
    if (to) request.set("to", to);
    void fetch(`/api/admin/system/logs?${request.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Request failed");
        return await response.json() as AuditResponse;
      })
      .then((result) => setResource({ key: requestKey, data: result, error: false }))
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setResource({ key: requestKey, data: null, error: true });
      });
    return () => controller.abort();
  }, [selectedGroups, cohort, page, searchQuery, from, to, retryVersion, requestKey]);

  const toggleGroup = (id: GroupId) => {
    const next = selectedGroups.includes(id) ? selectedGroups.filter((group) => group !== id) : [...selectedGroups, id];
    update({ groups: next.length === 0 ? null : next.join(",") });
  };
  const reset = () => {
    setSearchDraft({ key: searchQuery, value: "" });
    router.replace(pathname, { scroll: false });
  };
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, data?.totalPages ?? 1);
  const stats = [
    { icon: ZapIcon, label: messages.results, value: data?.total, scope: null },
    { icon: LayersIcon, label: messages.displayedRows, value: data?.items.length, scope: messages.statsPageOnly },
    { icon: Settings2Icon, label: messages.systemEvents, value: data?.items.filter((item) => item.groupId === null).length, scope: messages.statsPageOnly },
    { icon: ShieldCheckIcon, label: messages.adminEvents, value: data?.items.filter((item) => getGroup(item) === "admin").length, scope: messages.statsPageOnly },
  ];
  const selectedAmount = selectedItem ? moneyLabel(selectedItem) : null;
  const selectedRelatedHref = selectedItem ? relatedHref(selectedItem) : null;

  return <div className="flex min-w-0 flex-col gap-5">
    <dl aria-label={messages.stats} aria-live="polite" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border @xl/page:grid-cols-4">
      {stats.map(({ icon: Icon, label, value, scope }) => <div className="min-w-0 bg-card px-4 py-3" key={label}>
        <dt className="flex items-center gap-1.5 text-caption font-medium text-subtle-foreground"><Icon aria-hidden className="size-4 shrink-0 text-primary" />{label}</dt>
        <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"><span className="font-heading text-h3 tabular-nums text-foreground">{value?.toLocaleString("th-TH") ?? "—"}</span><span className="text-caption text-subtle-foreground">{scope ?? messages.total}</span></dd>
      </div>)}
    </dl>

    <DataPanel title={messages.filters}>
      <div className="grid gap-4 p-4 sm:p-5">
        <div className="grid gap-3 @lg/page:grid-cols-2 @4xl/page:grid-cols-[minmax(17rem,1fr)_minmax(11rem,0.75fr)_repeat(2,minmax(9rem,0.5fr))]">
          <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-foreground">{messages.search}
            <Input aria-label={messages.search} placeholder={messages.searchPlaceholder} value={searchText} onChange={(event) => setSearchDraft({ key: searchQuery, value: event.currentTarget.value })} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-foreground">{messages.cohort}
            <select aria-label={messages.cohort} className="h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring md:text-sm" value={cohort} onChange={(event) => update({ cohort: event.currentTarget.value === "all" ? null : event.currentTarget.value })}>
              <option value="all">{messages.allCohorts}</option><option value="system">{messages.systemOnly}</option>{cohorts.map((entry) => <option key={entry.id} value={entry.cohortCode}>{entry.nickname ? `${entry.cohortCode} · ${entry.nickname}` : entry.cohortCode}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-foreground">{messages.from}<Input aria-label={messages.from} type="date" value={from} onChange={(event) => update({ from: event.currentTarget.value || null })} /></label>
          <label className="flex min-w-0 flex-col gap-1.5 text-caption font-medium text-foreground">{messages.to}<Input aria-label={messages.to} type="date" value={to} onChange={(event) => update({ to: event.currentTarget.value || null })} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={messages.datePresets}>
          <span className="text-caption text-subtle-foreground">{messages.datePresets}</span>
          {([[1, messages.dateToday], [7, messages.dateWeek], [30, messages.dateMonth]] as const).map(([days, label]) => (
            <Button type="button" variant="outline" size="sm" className="min-h-11 rounded-[4px] @xl/page:min-h-8" key={days} onClick={() => update(datePreset(days))}>{label}</Button>
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-3"><p className="text-caption font-medium text-foreground">{messages.categories}</p><Button variant="ghost" size="sm" className="min-h-11" onClick={reset}>{messages.clear}</Button></div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={messages.categories}>
            {messages.categoriesList.map((item) => {
              const id = item.id as GroupId;
              const active = selectedGroups.includes(id);
              const Icon = ICONS[id];
              return <button key={id} type="button" aria-label={`${messages.filterCategory}: ${item.label}`} aria-pressed={active} onClick={() => toggleGroup(id)} className={cn("inline-flex min-h-11 items-center gap-2 rounded-[4px] border px-3 py-2 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring", active ? TONES[id].selected : TONES[id].neutral)}>
                <Icon aria-hidden className={cn("size-4 shrink-0", ICON_TONES[id])} />
                <span>{item.label}</span>
                {active && <CheckIcon aria-hidden className="size-3.5 shrink-0" />}
              </button>;
            })}
          </div>
        </div>
      </div>
    </DataPanel>

    <DataPanel title={messages.results}>
      {error ? <div className="flex min-h-32 flex-col items-center justify-center gap-3 p-6 text-center" role="alert"><p className="text-body-sm text-destructive">{messages.loadError}</p><Button variant="outline" onClick={() => setRetryVersion((value) => value + 1)}>{messages.retry}</Button></div> : loading && !data ? <div className="min-h-32 p-6 text-body-sm text-subtle-foreground" role="status">{messages.loading}</div> : !data?.items.length ? <div className="flex min-h-32 items-center justify-center p-6 text-body-sm text-subtle-foreground">{messages.noResults}</div> : <>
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
      {selectedItem && <DialogContent className="max-w-2xl gap-0 p-0" aria-label={messages.detailTitle}>
        <DialogHeader className="border-b border-border px-5 py-4 pr-12"><DialogTitle>{messages.detailTitle}</DialogTitle><DialogDescription>{messages.detailDescription}</DialogDescription></DialogHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Detail label={messages.time} value={formatTime(selectedItem.createdAt)} />
          <Detail label={messages.category} value={<CategoryBadge item={selectedItem} />} />
          <Detail label={messages.action} value={labelAction(selectedItem)} />
          <Detail label={messages.actor} value={<Actor item={selectedItem} />} />
          <Detail label={messages.group} value={groupLabel(selectedItem)} />
          <Detail label={messages.entity} value={[selectedItem.entityType, selectedItem.entityId].filter(Boolean).join(" · ") || "—"} />
          <Detail label={messages.eventId} value={<code className="break-all">{selectedItem.id}</code>} />
          <Detail label={messages.actionCode} value={<code className="break-all">{selectedItem.action}</code>} />
          {selectedAmount !== null && <Detail label={messages.amount} value={<span className="font-money tabular-nums">{selectedAmount}</span>} />}
          <div className="min-w-0 sm:col-span-2"><p className="mb-2 text-caption font-medium text-foreground">{messages.details}</p><pre className="max-h-64 overflow-auto rounded-md border border-border bg-secondary/40 p-3 text-caption whitespace-pre-wrap break-words">{JSON.stringify(safeMetadata(selectedItem.metadata) ?? messages.noMetadata, null, 2)}</pre></div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Badge variant="outline" className="rounded-sm">{messages.readOnly}</Badge>{selectedRelatedHref && <Button render={<Link href={selectedRelatedHref} />} nativeButton={false} variant="outline" className="min-h-11">{messages.openRelated}</Button>}</div>
        </div>
      </DialogContent>}
    </Dialog>
  </div>;
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) { return <div className="min-w-0"><p className="text-caption text-subtle-foreground">{label}</p><div className="mt-1 break-words text-body-sm text-foreground">{value}</div></div>; }
function CategoryBadge({ item }: { item: AuditItem }) {
  const group = getGroup(item);
  const config = group ? messages.categoriesList.find((entry) => entry.id === group) : undefined;
  const Icon = group ? ICONS[group] : CircleHelpIcon;
  const tone = group ? TONES[group].badge : "border-border bg-secondary/50 text-subtle-foreground";
  return <Badge variant="outline" className={cn("h-7 max-w-full gap-1.5 rounded-[4px] px-2.5 font-medium", tone)}><Icon aria-hidden className={cn("size-3.5 shrink-0", group && ICON_TONES[group])} /><span className="truncate">{config?.label ?? messages.unknownCategory}</span></Badge>;
}
function Actor({ item }: { item: AuditItem }) {
  const email = item.actor?.email ?? item.actorEmail;
  const name = item.actor?.name;
  return <><span className="block break-words">{item.actor?.system ? messages.systemActor : name ?? email ?? messages.unknownActor}</span>{!item.actor?.system && name && email && name !== email && <span className="block break-all text-caption text-subtle-foreground">{email}</span>}</>;
}
function LogRow({ item, onOpen }: { item: AuditItem; onOpen: (item: AuditItem) => void }) {
  return <TableRow><TableCell className="max-w-72 whitespace-normal font-medium">{labelAction(item)}</TableCell><TableCell className="text-caption tabular-nums text-subtle-foreground"><time dateTime={item.createdAt ?? undefined}>{formatTime(item.createdAt)}</time></TableCell><TableCell><CategoryBadge item={item} /></TableCell><TableCell className="max-w-52 whitespace-normal"><Actor item={item} /></TableCell><TableCell className="max-w-40 whitespace-normal text-subtle-foreground">{groupLabel(item)}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" className="min-h-11" aria-label={`${messages.viewDetails} ${labelAction(item)}`} onClick={() => onOpen(item)}>{messages.details}</Button></TableCell></TableRow>;
}
