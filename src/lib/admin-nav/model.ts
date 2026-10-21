import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftIcon,
  BanknoteIcon,
  CalendarRangeIcon,
  ClipboardCheckIcon,
  FolderKanbanIcon,
  GraduationCapIcon,
  Layers3Icon,
  LayoutDashboardIcon,
  MailIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SplitIcon,
  UserCheckIcon,
  UsersIcon,
  WalletCardsIcon,
} from "lucide-react";
import type { NavItem } from "@/components/nav/nav-active";

export type AdminNavItem = NavItem & { icon: LucideIcon };
export type AdminNavGroup = { label: string | null; items: AdminNavItem[] };
export type AdminNavModel = {
  label: "เมนูรุ่น" | "เมนูระบบ";
  groups: AdminNavGroup[];
  mobilePrimaryHref: string;
  flatItems: AdminNavItem[];
};

export function getAdminNav({
  pathname,
  isSuperAdmin,
  groupAdminCohortCode,
  pendingUsers,
  pendingSlipReviews,
}: {
  pathname: string;
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  pendingUsers: number;
  pendingSlipReviews: number;
}): AdminNavModel {
  const segments = pathname.split("/").filter(Boolean);
  const routeCohortCode = segments[0] === "admin" && /^\d{2}$/.test(segments[1] ?? "")
    ? segments[1]
    : null;
  const insideCohort = isSuperAdmin ? routeCohortCode !== null : true;
  const cohortCode = isSuperAdmin ? routeCohortCode : groupAdminCohortCode;

  if (insideCohort && cohortCode) {
    const groups: AdminNavGroup[] = [
      ...(isSuperAdmin
        ? [{
            label: null,
            items: [{ href: "/admin", label: "กลับไปทุกรุ่น", exact: true, badge: pendingUsers, badgeLabel: "คำขอรอตรวจสอบ", icon: ArrowLeftIcon }],
          }]
        : []),
      { label: "ภาพรวม", items: [{ href: `/admin/${cohortCode}`, label: "แดชบอร์ด", icon: LayoutDashboardIcon }] },
      {
        label: "การเงิน",
        items: [
          {
            href: `/admin/${cohortCode}/payments?status=pending_review`,
            activePathPrefixes: [`/admin/${cohortCode}/payments`],
            label: "ตรวจสอบสลิป",
            badge: pendingSlipReviews,
            badgeLabel: "สลิปรอตรวจสอบ",
            icon: ClipboardCheckIcon,
          },
          { href: `/admin/${cohortCode}/collections`, label: "รายการเก็บเงิน", icon: BanknoteIcon },
          { href: `/admin/${cohortCode}/balance`, label: "ยอดเงินกลาง", icon: WalletCardsIcon },
        ],
      },
      {
        label: "สมาชิก",
        items: [
          { href: `/admin/${cohortCode}/members`, label: "สมาชิก", icon: UsersIcon },
          { href: `/admin/${cohortCode}/students`, label: "รายชื่อนักศึกษา", icon: GraduationCapIcon },
        ],
      },
      {
        label: "ดูแลรุ่น",
        items: [
          { href: `/admin/${cohortCode}/notifications`, label: "การแจ้งเตือน", icon: MailIcon },
          { href: `/admin/${cohortCode}/settings`, label: "ตั้งค่ารุ่น", icon: SlidersHorizontalIcon },
        ],
      },
    ];
    const flatItems = groups.flatMap((group) => group.items);
    return { label: "เมนูรุ่น", groups, mobilePrimaryHref: `/admin/${cohortCode}/payments?status=pending_review`, flatItems };
  }

  if (!isSuperAdmin) {
    return { label: "เมนูรุ่น", groups: [], mobilePrimaryHref: "/admin", flatItems: [] };
  }

  const groups: AdminNavGroup[] = [
    { label: "ภาพรวม", items: [{ href: "/admin", label: "ภาพรวมทุกรุ่น", exact: true, icon: Layers3Icon }] },
    {
      label: "งานรอดำเนินการ",
      items: [{ href: "/admin/system/pending", label: "คำขอรอตรวจสอบ", badge: pendingUsers, badgeLabel: "คำขอรอตรวจสอบ", icon: UserCheckIcon }],
    },
    {
      label: "โครงสร้างรุ่น",
      items: [
        { href: "/admin/system/cohorts", label: "จัดการรุ่น", icon: FolderKanbanIcon },
        { href: "/admin/system/academic-year", label: "ปีการศึกษา", icon: CalendarRangeIcon },
        { href: "/admin/system/students", label: "นักศึกษาทั้งหมด", icon: GraduationCapIcon },
      ],
    },
    { label: "การเงินข้ามรุ่น", items: [{ href: "/admin/system/batches", label: "เรียกเงินข้ามรุ่น", icon: SplitIcon }] },
    {
      label: "สิทธิ์และระบบ",
      items: [
        { href: "/admin/system/admins", label: "แอดมิน", icon: ShieldCheckIcon },
        { href: "/admin/system/settings", label: "ตั้งค่าระบบ", icon: Settings2Icon },
      ],
    },
  ];
  const flatItems = groups.flatMap((group) => group.items);
  return { label: "เมนูระบบ", groups, mobilePrimaryHref: "/admin/system/pending", flatItems };
}
