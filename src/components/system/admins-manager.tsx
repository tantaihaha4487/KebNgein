"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SearchIcon, ShieldCheckIcon, UsersIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { UserStatusBadge } from "@/components/ui/status-badge";

export type SuperAdminRow = { id: string; name: string; email: string; status: "active" | "disabled" | "pending" | "onboarding" | "rejected"; superAdminSource: "env" | "ui" | null };
export type AdminCohort = { id: string; cohortCode: string; nickname: string | null; status: "active" | "archived" };
type SearchUser = { id: string; name: string; email: string; emailVerified: boolean };
type GroupMember = { id: string; name: string; email: string; isGroupAdmin: boolean; student: { studentId: string; fullName: string; status: string } | null };

export function AdminsManager({ superAdmins, cohorts, currentUserId }: { superAdmins: SuperAdminRow[]; cohorts: AdminCohort[]; currentUserId: string }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState<SearchUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedCohort, setSelectedCohort] = useState(cohorts[0]?.id ?? "");
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loadedCohortId, setLoadedCohortId] = useState("");
  const [busyUser, setBusyUser] = useState("");
  const activeSuperCount = superAdmins.filter((user) => user.status === "active").length;

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/admin/system/admins/super?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const data = await response.json() as { users?: SearchUser[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "ค้นหาผู้ใช้ไม่สำเร็จ");
        setMatches(data.users ?? []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "ค้นหาผู้ใช้ไม่สำเร็จ");
      } finally { setSearching(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search]);

  useEffect(() => {
    if (!selectedCohort) return;
    const controller = new AbortController();
    fetch(`/api/admin/system/admins/groups?groupId=${encodeURIComponent(selectedCohort)}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as { members?: GroupMember[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "โหลดสมาชิกรุ่นไม่สำเร็จ");
        setMembers(data.members ?? []);
        setLoadedCohortId(selectedCohort);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          toast.error(error instanceof Error ? error.message : "โหลดสมาชิกรุ่นไม่สำเร็จ");
          setMembers([]);
          setLoadedCohortId(selectedCohort);
        }
      });
    return () => controller.abort();
  }, [selectedCohort]);

  async function mutate(url: string, method: string, body?: { userId?: string; enabled?: boolean; targetUserId?: string }, success = "บันทึกสิทธิ์แล้ว") {
    setBusyUser(url);
    try {
      const response = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "ดำเนินการไม่สำเร็จ");
      toast.success(success);
      if (url.includes("/admins/super")) router.refresh();
      else setMembers((rows) => rows.map((member) => member.id === body?.userId ? { ...member, isGroupAdmin: Boolean(body?.enabled) } : member));
      setMatches((rows) => rows.filter((user) => user.id !== body?.targetUserId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ดำเนินการไม่สำเร็จ");
    } finally { setBusyUser(""); }
  }

  return (
    <Tabs defaultValue="super" className="flex flex-col gap-6">
      <TabsList variant="line" className="w-full sm:w-fit">
        <TabsTrigger value="super" className="min-h-11">Super admin</TabsTrigger>
        <TabsTrigger value="group" className="min-h-11">Group admin</TabsTrigger>
      </TabsList>

      <TabsContent value="super" className="flex flex-col gap-6">
        <Card>
          <CardHeader><CardTitle>แต่งตั้ง Super admin</CardTitle><CardDescription>ค้นหาบัญชีที่เปิดใช้งานแล้ว ต้องยืนยันอีเมล @ubu.ac.th ก่อนแต่งตั้ง</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2"><Label htmlFor="admin-user-search">ค้นหาด้วยชื่อหรืออีเมล</Label><div className="relative"><SearchIcon className="absolute top-3.5 left-3 size-4 text-subtle-foreground" aria-hidden /><Input id="admin-user-search" className="pl-10" value={search} onChange={(event) => { setSearch(event.target.value); setMatches([]); }} placeholder="พิมพ์อย่างน้อย 2 ตัวอักษร" autoComplete="off" /></div></div>
            {searching && <p className="text-caption text-subtle-foreground">กำลังค้นหา…</p>}
            {search.trim().length >= 2 && matches.length > 0 && <div className="rounded-md border"><Table><TableHeader><TableRow><TableHead>ผู้ใช้</TableHead><TableHead>อีเมล</TableHead><TableHead>ยืนยันอีเมล</TableHead><TableHead className="text-right">การดำเนินการ</TableHead></TableRow></TableHeader><TableBody>{matches.map((user) => <TableRow key={user.id}><TableCell>{user.name}</TableCell><TableCell>{user.email}</TableCell><TableCell>{user.emailVerified ? "ยืนยันแล้ว" : "ยังไม่ยืนยัน"}</TableCell><TableCell className="text-right"><Button size="sm" disabled={!user.emailVerified || busyUser.length > 0} onClick={() => mutate("/api/admin/system/admins/super", "POST", { targetUserId: user.id }, "แต่งตั้ง Super admin แล้ว")}>แต่งตั้ง</Button></TableCell></TableRow>)}</TableBody></Table></div>}
            {!searching && search.trim().length >= 2 && matches.length === 0 && <p className="text-body-sm text-subtle-foreground">ไม่พบผู้ใช้ที่ตรงกับคำค้น</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>รายชื่อ Super admin ({superAdmins.length})</CardTitle><CardDescription>บัญชีจาก ADMIN_EMAILS ต้องถอดอีเมลออกจากค่าระบบ จึงจะลดสิทธิ์ได้</CardDescription></CardHeader>
          <CardContent>
            {superAdmins.length === 0 ? <EmptyState icon={ShieldCheckIcon} title="ยังไม่มี Super admin" /> : <TooltipProvider><Table><TableHeader><TableRow><TableHead>ผู้ดูแล</TableHead><TableHead>แหล่งที่มา</TableHead><TableHead>สถานะ</TableHead><TableHead className="text-right">จัดการ</TableHead></TableRow></TableHeader><TableBody>{superAdmins.map((user) => {
              const reason = user.superAdminSource === "env" ? "บัญชีจาก ADMIN_EMAILS ต้องนำอีเมลออกจากค่าระบบ" : user.id === currentUserId ? "ไม่สามารถลดสิทธิ์ของบัญชีตัวเอง" : activeSuperCount === 0 || (user.status === "active" && activeSuperCount <= 1) ? "ระบบต้องเหลือ Super admin ที่ใช้งานได้อย่างน้อย 1 บัญชี" : null;
              return <TableRow key={user.id}><TableCell><span className="block font-medium">{user.name}</span><span className="text-caption text-subtle-foreground">{user.email}</span></TableCell><TableCell><Badge variant={user.superAdminSource === "env" ? "warning" : "secondary"}>{user.superAdminSource === "env" ? "จาก ADMIN_EMAILS" : "แต่งตั้งโดย Super admin"}</Badge></TableCell><TableCell><UserStatusBadge status={user.status} /></TableCell><TableCell className="text-right">{reason ? <Tooltip><TooltipTrigger render={<span tabIndex={0} className="inline-flex" />}><Button size="sm" variant="outline" disabled>ลดสิทธิ์</Button></TooltipTrigger><TooltipContent>{reason}</TooltipContent></Tooltip> : <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={busyUser.length > 0} onClick={() => mutate(`/api/admin/system/admins/super/${user.id}`, "DELETE", undefined, "ลดสิทธิ์ Super admin แล้ว")}>ลดสิทธิ์</Button>}</TableCell></TableRow>;
            })}</TableBody></Table></TooltipProvider>}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="group" className="flex flex-col gap-6">
        <Card>
          <CardHeader><CardTitle>Group admin ประจำรุ่น</CardTitle><CardDescription>เลือกจากสมาชิกที่เปิดใช้งานและเชื่อมกับระเบียนนักศึกษาในรุ่นนั้น</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:max-w-sm"><Label htmlFor="group-admin-cohort">เลือกรุ่น</Label><select id="group-admin-cohort" value={selectedCohort} onChange={(event) => setSelectedCohort(event.target.value)} className="h-11 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/25 md:text-body-sm">{cohorts.map((cohort) => <option key={cohort.id} value={cohort.id}>รุ่น {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}{cohort.status === "archived" ? " · เก็บถาวร" : ""}</option>)}</select></div>
            {!selectedCohort ? <EmptyState icon={UsersIcon} title="ยังไม่มีรุ่น" description="สร้างรุ่นก่อนแต่งตั้ง Group admin" /> : loadedCohortId !== selectedCohort ? <p className="text-body-sm text-subtle-foreground">กำลังโหลดสมาชิก…</p> : members.length === 0 ? <EmptyState icon={UsersIcon} title="ไม่พบสมาชิกที่เปิดใช้งาน" description="สมาชิกที่เชื่อมกับรุ่นนี้จะแสดงที่นี่" /> : <Table><TableHeader><TableRow><TableHead>สมาชิก</TableHead><TableHead>รหัสนักศึกษา</TableHead><TableHead>Group admin</TableHead><TableHead className="text-right">สิทธิ์</TableHead></TableRow></TableHeader><TableBody>{members.map((member) => <TableRow key={member.id}><TableCell><span className="block">{member.name}</span><span className="text-caption text-subtle-foreground">{member.email}</span></TableCell><TableCell>{member.student?.studentId ?? "—"}</TableCell><TableCell>{member.isGroupAdmin ? <Badge variant="secondary">Group admin</Badge> : <Badge variant="outline">สมาชิก</Badge>}</TableCell><TableCell className="text-right"><div className="inline-flex min-h-11 items-center gap-3"><Label htmlFor={`group-admin-${member.id}`} className="text-caption">{member.isGroupAdmin ? "ถอดสิทธิ์" : "แต่งตั้ง"}</Label><Switch id={`group-admin-${member.id}`} checked={member.isGroupAdmin} disabled={busyUser.length > 0} onCheckedChange={(enabled) => mutate("/api/admin/system/admins/groups", "POST", { userId: member.id, enabled })} aria-label={`${member.isGroupAdmin ? "ถอด" : "แต่งตั้ง"} Group admin ${member.name}`} /></div></TableCell></TableRow>)}</TableBody></Table>}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
