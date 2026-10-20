"use client";

import { usePathname } from "next/navigation";
import { NavLinks, type NavItem } from "@/components/nav/nav-links";

export function AdminNavigation({
  isSuperAdmin,
  groupAdminCohortCode,
  pendingUsers,
}: {
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  pendingUsers: number;
}) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const routeCohortCode = segments[0] === "admin" && /^\d{2}$/.test(segments[1] ?? "")
    ? segments[1]
    : null;
  const cohortCode = isSuperAdmin ? routeCohortCode : groupAdminCohortCode;
  const insideCohort = Boolean(routeCohortCode);

  const cohortItems: NavItem[] = cohortCode && insideCohort
    ? [
        // A Super admin inside a cohort gets one nav row; the switcher and this link lead back out.
        ...(isSuperAdmin ? [{ href: "/admin", label: "← ทุกรุ่น", exact: true, badge: pendingUsers, badgeLabel: "คำขอรอตรวจสอบ" }] : []),
        { href: `/admin/${cohortCode}`, label: "แดชบอร์ด" },
        { href: `/admin/${cohortCode}/payments`, label: "ตรวจสอบสลิป" },
        { href: `/admin/${cohortCode}/collections`, label: "รายการเก็บเงิน" },
        { href: `/admin/${cohortCode}/members`, label: "สมาชิก" },
        { href: `/admin/${cohortCode}/students`, label: "รายชื่อนักศึกษา" },
        { href: `/admin/${cohortCode}/balance`, label: "ยอดเงินกลาง" },
        { href: `/admin/${cohortCode}/notifications`, label: "การแจ้งเตือน" },
        { href: `/admin/${cohortCode}/settings`, label: "ตั้งค่ารุ่น" },
      ]
    : [];

  const systemItems: NavItem[] = isSuperAdmin && !insideCohort
    ? [
        { href: "/admin", label: "ภาพรวมทุกรุ่น", exact: true },
        { href: "/admin/system/cohorts", label: "จัดการรุ่น" },
        { href: "/admin/system/academic-year", label: "ปีการศึกษา" },
        { href: "/admin/system/students", label: "นักศึกษาทั้งหมด" },
        { href: "/admin/system/batches", label: "เรียกเงินข้ามรุ่น" },
        { href: "/admin/system/pending", label: "คำขอรอตรวจสอบ", badge: pendingUsers, badgeLabel: "คำขอรอตรวจสอบ" },
        { href: "/admin/system/admins", label: "แอดมิน" },
        { href: "/admin/system/settings", label: "ตั้งค่าระบบ" },
      ]
    : [];

  return (
    <>
      {cohortItems.length > 0 && (
        <div className="mx-auto w-full max-w-6xl px-4">
          <NavLinks items={cohortItems} label="เมนูรุ่น" mobilePrimaryHref={`/admin/${cohortCode}/payments`} />
        </div>
      )}
      {systemItems.length > 0 && (
        <div className="mx-auto w-full max-w-6xl px-4">
          <NavLinks items={systemItems} label="เมนูระบบ" mobilePrimaryHref="/admin/system/pending" />
        </div>
      )}
    </>
  );
}
