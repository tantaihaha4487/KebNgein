import { UserCheckIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { ApproveUserDialog } from "@/components/admin/approve-user-dialog";
import { RejectUserDialog } from "@/components/admin/reject-user-dialog";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { UserStatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { deriveCohortCode } from "@/lib/cohorts";
import { SystemNavigation } from "@/components/system/system-navigation";

export default async function SystemPendingPage() {
  await requireSuperAdminPage();
  await dbConnect();
  const [users, cohorts, settings] = await Promise.all([
    UserModel.find({ status: "pending" }).sort({ createdAt: 1 }).lean(),
    CohortGroupModel.find({}).sort({ cohortCode: 1 }).lean(),
    getSettings(),
  ]);
  const cohortByCode = new Map(cohorts.map((cohort) => [cohort.cohortCode, cohort]));
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">คิวผู้ใช้รอตรวจสอบ</h1><p className="text-body-sm text-subtle-foreground">ตรวจสอบรหัสนักศึกษาและอนุมัติการเข้าใช้งาน</p></header>
    <SystemNavigation activePath="/admin/system/pending" />
    <Card><CardHeader><CardTitle>รายการรออนุมัติ ({users.length})</CardTitle><CardDescription>รุ่นแสดงจากสองหลักแรกของรหัสนักศึกษาที่ผู้ใช้ส่งมา</CardDescription></CardHeader><CardContent>
      {users.length === 0 ? <EmptyState icon={UserCheckIcon} title="ไม่มีผู้ใช้รอตรวจสอบ" description="เมื่อมีผู้ใช้ส่งรหัสนักศึกษา รายการจะแสดงที่นี่" /> : <Table><TableHeader><TableRow><TableHead>ผู้ใช้</TableHead><TableHead>รหัสที่ส่งมา</TableHead><TableHead>รุ่นที่คาดหมาย</TableHead><TableHead>สถานะ</TableHead><TableHead className="text-right">ดำเนินการ</TableHead></TableRow></TableHeader><TableBody>{users.map((user) => {
        const submitted = user.submittedStudentId ?? "";
        const code = user.submittedCohortCode ?? (submitted ? deriveCohortCode(submitted) : "");
        const cohort = cohortByCode.get(code);
        return <TableRow key={String(user._id)}><TableCell><span className="block font-medium">{user.name}</span><span className="text-caption text-subtle-foreground">{user.email}</span></TableCell><TableCell className="font-mono text-body-sm">{submitted || "ยังไม่ได้ส่ง"}</TableCell><TableCell>{cohort ? <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : code ? `ยังไม่มีรุ่น ${code}` : "—"}</TableCell><TableCell><UserStatusBadge status="pending" /></TableCell><TableCell><div className="flex flex-wrap justify-end gap-2"><ApproveUserDialog userId={String(user._id)} userName={user.name} defaultStudentId={submitted} /><RejectUserDialog userId={String(user._id)} userName={user.name} /></div></TableCell></TableRow>;
      })}</TableBody></Table>}
    </CardContent></Card>
  </main>;
}
