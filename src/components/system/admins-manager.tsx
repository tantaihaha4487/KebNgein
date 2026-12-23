"use client";

import { systemAdminsManagerMessages as messages } from "@/i18n/messages/th/admin/system";
import { formatMessage } from "@/i18n/format-message";


import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2Icon, KeyRoundIcon, SearchIcon, ShieldCheckIcon, UserCogIcon, UsersIcon, XCircleIcon } from "lucide-react";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusActionRow } from "@/components/ui/status-action-row";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StudentRecordStatusBadge, UserStatusBadge } from "@/components/ui/status-badge";

export type SuperAdminRow = { id: string; name: string; email: string; status: "active" | "disabled" | "pending" | "onboarding" | "rejected"; superAdminSource: "env" | "ui" | null };
export type AdminCohort = { id: string; cohortCode: string; nickname: string | null; status: "active" | "archived" };
type SearchUser = { id: string; name: string; email: string; emailVerified: boolean };
type GroupMember = { id: string; name: string; email: string; isGroupAdmin: boolean; canAppoint: boolean; student: { studentId: string; fullName: string; status: string } | null };

export function AdminsManager({ superAdmins, cohorts, currentUserId }: { superAdmins: SuperAdminRow[]; cohorts: AdminCohort[]; currentUserId: string }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedCohort, setSelectedCohort] = useState(cohorts[0]?.id ?? "");
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loadedCohortId, setLoadedCohortId] = useState("");
  const [busyUser, setBusyUser] = useState("");
  const [demoteTarget, setDemoteTarget] = useState<SuperAdminRow | null>(null);
  const [removeTarget, setRemoveTarget] = useState<GroupMember | null>(null);
  const activeSuperCount = superAdmins.filter((user) => user.status === "active").length;
  const selectedCohortRecord = cohorts.find((cohort) => cohort.id === selectedCohort);

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/admin/system/admins/super?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const data = await response.json() as { users?: SearchUser[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? messages.searchError);
        setMatches(data.users ?? []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : messages.searchError);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search]);

  useEffect(() => {
    if (!selectedCohort) return;
    const controller = new AbortController();
    fetch(`/api/admin/system/admins/groups?groupId=${encodeURIComponent(selectedCohort)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as { members?: GroupMember[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? messages.error);
        setMembers(data.members ?? []);
        setLoadedCohortId(selectedCohort);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          toast.error(error instanceof Error ? error.message : messages.error);
          setMembers([]);
          setLoadedCohortId(selectedCohort);
        }
      });
    return () => controller.abort();
  }, [selectedCohort]);

  async function mutate(url: string, method: string, body?: { userId?: string; enabled?: boolean; targetUserId?: string }, success: string = messages.save, onSuccess?: () => void) {
    setBusyUser(url);
    try {
      const response = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? messages.error2);
      toast.success(success);
      onSuccess?.();
      if (url.includes("/admins/super")) router.refresh();
      else setMembers((rows) => rows
        .map((member) => member.id === body?.userId ? { ...member, isGroupAdmin: Boolean(body?.enabled) } : member)
        .filter((member) => member.isGroupAdmin || member.canAppoint));
      setMatches((rows) => rows.filter((user) => user.id !== body?.targetUserId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.error2);
    } finally {
      setBusyUser("");
    }
  }

  function changeGroupAdmin(member: GroupMember, enabled: boolean) {
    if (!enabled) {
      setRemoveTarget(member);
      return;
    }
    void mutate("/api/admin/system/admins/groups", "POST", { userId: member.id, enabled });
  }

  return (
    <Tabs defaultValue="super" className="flex flex-col gap-6">
      <TabsList variant="line" className="w-full sm:w-fit">
        <TabsTrigger value="super" className="min-h-11">{messages.copy}<span className="ml-1 font-money text-caption text-subtle-foreground">({superAdmins.length})</span></TabsTrigger>
        <TabsTrigger value="group" className="min-h-11">{messages.copy2}<span className="ml-1 font-money text-caption text-subtle-foreground">({members.filter((member) => member.isGroupAdmin).length})</span></TabsTrigger>
      </TabsList>

      <TabsContent value="super" className="grid min-w-0 gap-6 @5xl/page:grid-cols-[minmax(0,1fr)_20rem] @5xl/page:items-start">
        <DataPanel title={messages.title} description={messages.description}>
          {superAdmins.length === 0 ? <div className="px-4 pb-5 sm:px-6"><EmptyState icon={ShieldCheckIcon} title={messages.title2} /></div> : <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader><TableRow><TableHead>{messages.copy3}</TableHead><TableHead>{messages.copy4}</TableHead><TableHead>{messages.status}</TableHead><TableHead className="text-right">{messages.copy5}</TableHead></TableRow></TableHeader>
                <TableBody>{superAdmins.map((user) => {
                  const reason = demotionBlock(user, currentUserId, activeSuperCount);
                  return <TableRow key={user.id}>
                    <TableCell><span className="block font-medium">{user.name}</span><span className="text-caption text-subtle-foreground">{user.email}</span></TableCell>
                    <TableCell><SourceBadge source={user.superAdminSource} /></TableCell>
                    <TableCell><UserStatusBadge status={user.status} /></TableCell>
                    <TableCell className="text-right"><div className="flex flex-col items-end gap-1"><Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={Boolean(reason) || Boolean(busyUser)} onClick={() => setDemoteTarget(user)}>{messages.copy6}</Button>{reason && <span className="max-w-48 text-right text-caption whitespace-normal text-subtle-foreground">{reason}</span>}</div></TableCell>
                  </TableRow>;
                })}</TableBody>
              </Table>
            </div>
            <div className="@4xl/page:hidden">
              <RowCardList>{superAdmins.map((user) => {
                const reason = demotionBlock(user, currentUserId, activeSuperCount);
                return <RowCard key={user.id} title={user.name} subtitle={user.email} status={<UserStatusBadge status={user.status} />}>
                  <StatusActionRow className="justify-between" status={<SourceBadge source={user.superAdminSource} />}
                    action={<Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={Boolean(reason) || Boolean(busyUser)} onClick={() => setDemoteTarget(user)}>{messages.copy6}</Button>} />
                  {reason && <p className="mt-2 text-caption text-subtle-foreground">{reason}</p>}
                </RowCard>;
              })}</RowCardList>
            </div>
          </>}
        </DataPanel>

        <DataPanel title={messages.title3} description={messages.searchDescription}>
          <div className="flex flex-col gap-4 px-4 pb-5 sm:px-6">
            <div className="flex flex-col gap-2"><Label htmlFor="admin-user-search">{messages.search}</Label><div className="relative"><SearchIcon className="absolute top-3.5 left-3 size-4 text-subtle-foreground" aria-hidden /><Input id="admin-user-search" className="pl-10" value={search} onChange={(event) => { setSearch(event.target.value); setMatches([]); }} placeholder={messages.placeholder} autoComplete="off" /></div></div>
            {searching && <p role="status" className="text-caption text-subtle-foreground">{messages.loading}</p>}
            {search.trim().length >= 2 && matches.length > 0 && <div className="divide-y divide-border overflow-hidden rounded-md border border-border">{matches.map((user) => <div key={user.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-3"><div className="min-w-0 flex-1"><p className="truncate text-body-sm font-medium">{user.name}</p><p className="truncate text-caption text-subtle-foreground">{user.email}</p><p className={user.emailVerified ? "mt-1 flex items-center gap-1 text-caption text-success-foreground" : "mt-1 flex items-center gap-1 text-caption text-warning-foreground"}>{user.emailVerified ? <CheckCircle2Icon aria-hidden className="size-3.5" /> : <XCircleIcon aria-hidden className="size-3.5" />}{user.emailVerified ? messages.confirm : messages.text}</p></div><Button size="sm" disabled={!user.emailVerified || Boolean(busyUser)} onClick={() => mutate("/api/admin/system/admins/super", "POST", { targetUserId: user.id }, messages.onClick)}>{messages.copy7}</Button></div>)}</div>}
            {!searching && search.trim().length >= 2 && matches.length === 0 && <p className="text-body-sm text-subtle-foreground">{messages.notFound}</p>}
          </div>
        </DataPanel>
      </TabsContent>

      <TabsContent value="group" className="min-w-0">
        <DataPanel
          title={messages.title4}
          description={messages.selectDescription}
          toolbar={<div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="flex flex-col gap-2 sm:max-w-sm sm:flex-1"><Label htmlFor="group-admin-cohort">{messages.toolbar}</Label><select id="group-admin-cohort" value={selectedCohort} onChange={(event) => setSelectedCohort(event.target.value)} className="h-11 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm">{cohorts.map((cohort) => <option key={cohort.id} value={cohort.id}>{messages.cohort}{cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}{cohort.status === "archived" ? messages.text2 : ""}</option>)}</select></div>{selectedCohortRecord && <div className="flex min-h-11 items-center gap-2 text-body-sm text-subtle-foreground"><CohortMonogram code={selectedCohortRecord.cohortCode} status={selectedCohortRecord.status} size="sm" /><span>{selectedCohortRecord.nickname ?? formatMessage(messages.text3, { cohortCode: `${selectedCohortRecord.cohortCode}` })}</span></div>}</div>}
        >
          {!selectedCohort ? <div className="p-4 sm:p-6"><EmptyState icon={UsersIcon} title={messages.title5} description={messages.createDescription} /></div>
            : loadedCohortId !== selectedCohort ? <GroupMembersSkeleton />
              : members.length === 0 ? <div className="p-4 sm:p-6"><EmptyState icon={UsersIcon} title={messages.notFoundTitle} /></div>
                : <>
                  <div className="hidden @4xl/page:block">
                    <Table>
                      <TableHeader><TableRow><TableHead>{messages.members}</TableHead><TableHead>{messages.studentId}</TableHead><TableHead>{messages.title4}</TableHead><TableHead className="text-right">{messages.copy8}</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {members.map((member) => (
                          <TableRow key={member.id}>
                            <TableCell><span className="block font-medium">{member.name}</span><span className="text-caption text-subtle-foreground">{member.email}</span></TableCell>
                            <TableCell><GroupStudentRecord student={member.student} /></TableCell>
                            <TableCell>{member.isGroupAdmin ? <Badge variant="secondary">{messages.title4}</Badge> : <Badge variant="outline">{messages.members}</Badge>}</TableCell>
                            <TableCell className="text-right"><GroupRoleSwitch member={member} disabled={Boolean(busyUser)} onChange={changeGroupAdmin} /></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <RowCardList className="@4xl/page:hidden">
                    {members.map((member) => (
                      <RowCard
                        key={member.id}
                        title={member.name}
                        subtitle={<div className="flex flex-col gap-1"><span>{member.email}</span><GroupStudentRecord student={member.student} /></div>}
                        status={member.isGroupAdmin ? <Badge variant="secondary">{messages.title4}</Badge> : <Badge variant="outline">{messages.members}</Badge>}
                      >
                        <GroupRoleSwitch member={member} disabled={Boolean(busyUser)} onChange={changeGroupAdmin} />
                      </RowCard>
                    ))}
                  </RowCardList>
                </>}
        </DataPanel>
      </TabsContent>

      <AlertDialog open={Boolean(demoteTarget)} onOpenChange={(open) => !open && setDemoteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{messages.copy9}{demoteTarget?.name}?</AlertDialogTitle><AlertDialogDescription>{messages.required}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{messages.cancel}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={!demoteTarget || Boolean(busyUser)} onClick={() => demoteTarget && void mutate(`/api/admin/system/admins/super/${demoteTarget.id}`, "DELETE", undefined, messages.onClick2, () => setDemoteTarget(null))}>{messages.copy10}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(removeTarget)} onOpenChange={(open) => !open && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{messages.copy11}{removeTarget?.name}?</AlertDialogTitle><AlertDialogDescription>{messages.copy12}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{messages.cancel}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={!removeTarget || Boolean(busyUser)} onClick={() => removeTarget && void mutate("/api/admin/system/admins/groups", "POST", { userId: removeTarget.id, enabled: false }, messages.save, () => setRemoveTarget(null))}>{messages.copy13}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}

function demotionBlock(user: SuperAdminRow, currentUserId: string, activeSuperCount: number) {
  if (user.superAdminSource === "env") return messages.required2;
  if (user.id === currentUserId) return messages.unable;
  if (user.superAdminSource !== "ui") return messages.text4;
  if (user.status === "active" && activeSuperCount <= 1) return messages.required;
  return "";
}

function SourceBadge({ source }: { source: SuperAdminRow["superAdminSource"] }) {
  if (source === "env") return <Badge variant="outline"><KeyRoundIcon aria-hidden />{messages.copy14}</Badge>;
  if (source === "ui") return <Badge variant="secondary"><UserCogIcon aria-hidden />{messages.copy15}</Badge>;
  return <Badge variant="outline">{messages.copy16}</Badge>;
}

function GroupRoleSwitch({ member, disabled, onChange }: { member: GroupMember; disabled: boolean; onChange: (member: GroupMember, enabled: boolean) => void }) {
  return <div className="flex min-h-11 items-center justify-between gap-3 sm:justify-end"><Label htmlFor={`group-admin-${member.id}`} className="text-body-sm">{member.isGroupAdmin ? messages.text5 : messages.copy7}</Label><Switch id={`group-admin-${member.id}`} checked={member.isGroupAdmin} disabled={disabled} onCheckedChange={(enabled) => onChange(member, enabled)} aria-label={formatMessage(messages.ariaLabel2, { value: `${member.isGroupAdmin ? messages.ariaLabel : messages.copy7}`, name: `${member.name}` })} /></div>;
}

function GroupStudentRecord({ student }: { student: GroupMember["student"] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-body-sm text-foreground">{student?.studentId ?? "—"}</span>
      {student?.status === "disabled" && <StudentRecordStatusBadge status={student.status} />}
    </div>
  );
}

function GroupMembersSkeleton() {
  return <div aria-busy="true" className="flex flex-col divide-y divide-border">
    <span className="sr-only">{messages.loading2}</span>
    {Array.from({ length: 4 }, (_, index) => <div key={index} className="flex min-h-16 items-center justify-between gap-4 px-4 py-3 sm:px-6"><div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-3 w-56 max-w-full" /></div><Skeleton className="h-8 w-20" /></div>)}
  </div>;
}
