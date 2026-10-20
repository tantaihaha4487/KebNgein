import { GraduationCapIcon, UsersIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AddStudentDialog } from "@/components/admin/add-student-dialog";
import { CsvImportDialog } from "@/components/admin/csv-import-dialog";
import { EditStudentDialog } from "@/components/admin/edit-student-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { ToggleStudentStatusDialog } from "@/components/admin/toggle-student-status-dialog";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { MoveStudentDialog } from "@/components/system/move-student-dialog";
import { SystemNavigation } from "@/components/system/system-navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { StudentRecordStatusBadge } from "@/components/ui/status-badge";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { cn } from "@/lib/utils";
import type { StudentRecordStatus } from "@/lib/constants";
import type { CohortAdminRow } from "@/components/system/cohort-manager";

export default async function SystemStudentsPage({ searchParams }: {
  searchParams: Promise<{ cohort?: string | string[]; error?: string | string[] }>;
}) {
  await requireSuperAdminPage();
  const query = await searchParams;
  const filterCode = Array.isArray(query.cohort) ? query.cohort[0] : query.cohort ?? "";
  await dbConnect();
  const [cohorts, settings] = await Promise.all([
    CohortGroupModel.find({}).sort({ cohortCode: 1 }).lean(),
    getSettings(),
  ]);
  const selectedCohort = cohorts.find((cohort) => cohort.cohortCode === filterCode);
  const recordFilter = filterCode ? (selectedCohort ? { groupId: selectedCohort._id } : { _id: { $exists: false } }) : {};
  const [records, activeUnlinkedUsers, available] = await Promise.all([
    StudentRecordModel.find(recordFilter)
      .sort({ studentId: 1 }).populate("linkedUserId", "name email").lean(),
    UserModel.find({ status: "active", studentRecordId: null }).select("name email").sort({ email: 1 }).lean(),
    StudentRecordModel.find({ status: "available" }).select("studentId fullName rosterEmail").sort({ studentId: 1 }).lean(),
  ]);
  const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
  const cohortRows: CohortAdminRow[] = cohorts.map((cohort) => ({
    id: String(cohort._id), cohortCode: cohort.cohortCode, nickname: cohort.nickname ?? null,
    status: cohort.status, members: 0, groupAdmins: 0,
  }));
  const availableRecords: LinkableStudentRecord[] = available.map((record) => ({
    id: String(record._id), studentId: record.studentId, fullName: record.fullName, rosterEmail: record.rosterEmail ?? null,
  }));
  const errorCode = Array.isArray(query.error) ? query.error[0] : query.error;

  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">นักศึกษาทุกรุ่น</h1><p className="text-body-sm text-subtle-foreground">ดูแลรายชื่อนักศึกษา นำเข้า CSV เชื่อมบัญชี และย้ายสมาชิกระหว่างรุ่น</p></header>
    <SystemNavigation activePath="/admin/system/students" />
    {filterCode && !selectedCohort && <p role="status" className="text-body-sm text-destructive">ไม่พบรุ่น {filterCode}</p>}
    {errorCode && <p role="status" className="rounded-md border border-warning/40 bg-warning/[0.08] p-3 text-body-sm">ดำเนินการไม่สำเร็จ กรุณาตรวจสอบข้อมูลแล้วลองอีกครั้ง</p>}
    <div className="flex flex-wrap gap-2"><AddStudentDialog /><CsvImportDialog /></div>
    <Card>
      <CardHeader><CardTitle>{selectedCohort ? `รายชื่อนักศึกษา — รุ่น ${selectedCohort.cohortCode}` : "รายชื่อนักศึกษาทุกรุ่น"} ({records.length})</CardTitle><CardDescription>การย้ายรุ่นจะเปลี่ยน cohort ของระเบียนและสมาชิก โดยเก็บประวัติเดิมไว้กับรุ่นที่เกิดรายการ</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form method="GET" className="flex flex-col gap-2 sm:max-w-md"><label htmlFor="cohort-filter" className="text-body-sm font-medium">กรองตามรุ่น</label><div className="flex gap-2"><select id="cohort-filter" name="cohort" defaultValue={selectedCohort?.cohortCode ?? ""} className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/25 md:text-body-sm"><option value="">ทุกรุ่น</option>{cohorts.map((cohort) => <option key={String(cohort._id)} value={cohort.cohortCode}>รุ่น {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}{cohort.status === "archived" ? " · เก็บถาวร" : ""}</option>)}</select><Button type="submit" variant="outline">กรอง</Button>{selectedCohort && <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "ghost" }))}>ล้างตัวกรอง</Link>}</div></form>
        {records.length === 0 ? <EmptyState icon={UsersIcon} title="ไม่พบรายชื่อนักศึกษา" description={selectedCohort ? "รุ่นนี้ยังไม่มีรายชื่อ หรือไม่มีข้อมูลที่ตรงกับตัวกรอง" : "เพิ่มรายชื่อหรือใช้ไฟล์ CSV เพื่อนำเข้าหลายรายการพร้อมกัน"} /> : <Table><TableHeader><TableRow><TableHead>รหัสนักศึกษา</TableHead><TableHead>ชื่อ-นามสกุล</TableHead><TableHead>รุ่น</TableHead><TableHead>อีเมล</TableHead><TableHead>สถานะ</TableHead><TableHead>บัญชีที่เชื่อม</TableHead><TableHead className="text-right">จัดการ</TableHead></TableRow></TableHeader><TableBody>{records.map((student) => {
          const id = String(student._id);
          const linkedUser = student.linkedUserId as unknown as { name?: string; email?: string } | null;
          const cohort = cohortById.get(String(student.groupId));
          const status = student.status as StudentRecordStatus;
          return <TableRow key={id}><TableCell className="font-mono">{student.studentId}</TableCell><TableCell>{student.fullName}{student.nickname && <span className="ml-1 text-caption text-subtle-foreground">({student.nickname})</span>}</TableCell><TableCell>{cohort ? <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : "—"}</TableCell><TableCell>{student.rosterEmail ?? "—"}</TableCell><TableCell><StudentRecordStatusBadge status={status} /></TableCell><TableCell>{linkedUser ? <span className="text-body-sm">{linkedUser.name}<span className="text-caption text-subtle-foreground"> ({linkedUser.email})</span></span> : "—"}</TableCell><TableCell><div className="flex min-w-56 flex-wrap justify-end gap-2"><EditStudentDialog studentRecordId={id} studentId={student.studentId} fullName={student.fullName} nickname={student.nickname ?? null} rosterEmail={student.rosterEmail ?? null} status={status} /><ToggleStudentStatusDialog studentRecordId={id} fullName={student.fullName} status={status} /><MoveStudentDialog studentRecordId={id} studentName={student.fullName} currentGroupId={String(student.groupId)} cohorts={cohortRows} /></div></TableCell></TableRow>;
        })}</TableBody></Table>}
      </CardContent>
    </Card>

    <Card><CardHeader><CardTitle>บัญชีที่ยังไม่เชื่อมระเบียนนักศึกษา ({activeUnlinkedUsers.length})</CardTitle><CardDescription>เลือกเชื่อมกับรายชื่อที่ยังว่าง เพื่อให้บัญชีสมาชิกถูกจัดอยู่ในรุ่นและมีสิทธิ์เข้าร่วมรายการเก็บเงิน</CardDescription></CardHeader><CardContent>
      {activeUnlinkedUsers.length === 0 ? <EmptyState icon={GraduationCapIcon} title="ไม่มีบัญชีที่รอเชื่อม" description="บัญชีที่ใช้งานอยู่และยังไม่มีรหัสนักศึกษาจะแสดงที่นี่" /> : <Table><TableHeader><TableRow><TableHead>บัญชี</TableHead><TableHead>อีเมล</TableHead><TableHead className="text-right">เชื่อมระเบียน</TableHead></TableRow></TableHeader><TableBody>{activeUnlinkedUsers.map((user) => <TableRow key={String(user._id)}><TableCell>{user.name}</TableCell><TableCell>{user.email}</TableCell><TableCell className="text-right"><LinkStudentRecordDialog userId={String(user._id)} userName={user.name} userEmail={user.email} availableRecords={availableRecords} /></TableCell></TableRow>)}</TableBody></Table>}
    </CardContent></Card>
  </main>;
}
