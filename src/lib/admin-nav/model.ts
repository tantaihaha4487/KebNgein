import { adminNavModelMessages as messages } from "@/i18n/messages/th/admin/admin-nav";

import { problemReportMessages } from "@/i18n/messages/th/common/problem-reports";
import { adminReportsPath } from "@/lib/problem-reports/contract";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftIcon,
  BanknoteIcon,
  ClipboardCheckIcon,
  FolderKanbanIcon,
  GraduationCapIcon,
  Layers3Icon,
  LayoutDashboardIcon,
  MailIcon,
  MessageSquareWarningIcon,
  Settings2Icon,
  ScrollTextIcon,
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
  label: (typeof messages)["cohortMenu" | "systemMenu"];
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
  newReports = 0,
}: {
  pathname: string;
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  pendingUsers: number;
  pendingSlipReviews: number;
  newReports?: number;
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
            items: [{ href: "/admin", label: messages.backToCohorts, exact: true, badge: pendingUsers, badgeLabel: messages.pendingRequests, icon: ArrowLeftIcon }],
          }]
        : []),
      { label: messages.overview, items: [{ href: `/admin/${cohortCode}`, label: messages.dashboard, icon: LayoutDashboardIcon }] },
      {
        label: messages.cohortFinance,
        items: [
          {
            href: `/admin/${cohortCode}/payments?status=pending_review`,
            activePathPrefixes: [`/admin/${cohortCode}/payments`],
            label: messages.reviewSlips,
            badge: pendingSlipReviews,
            badgeLabel: messages.pendingSlips,
            icon: ClipboardCheckIcon,
          },
          { href: `/admin/${cohortCode}/collections`, label: messages.collection, icon: BanknoteIcon },
          { href: `/admin/${cohortCode}/balance`, label: messages.treasury, icon: WalletCardsIcon },
        ],
      },
      {
        label: messages.members,
        items: [
          { href: `/admin/${cohortCode}/members`, label: messages.members, icon: UsersIcon },
          { href: `/admin/${cohortCode}/students`, label: messages.studentRoster, icon: GraduationCapIcon },
        ],
      },
      {
        label: messages.cohortManagement,
        items: [
          { href: `/admin/${cohortCode}/notifications`, label: messages.notifications, icon: MailIcon },
          { href: `/admin/${cohortCode}/settings`, label: messages.cohortSettings, icon: SlidersHorizontalIcon },
        ],
      },
    ];
    const flatItems = groups.flatMap((group) => group.items);
    return { label: messages.cohortMenu, groups, mobilePrimaryHref: `/admin/${cohortCode}/payments?status=pending_review`, flatItems };
  }

  if (!isSuperAdmin) {
    return { label: messages.cohortMenu, groups: [], mobilePrimaryHref: "/admin", flatItems: [] };
  }

  const groups: AdminNavGroup[] = [
    { label: messages.overview, items: [{ href: "/admin", label: messages.allCohortsOverview, exact: true, icon: Layers3Icon }] },
    {
      label: messages.pendingWork,
      items: [
        { href: "/admin/system/pending", label: messages.pendingRequests, badge: pendingUsers, badgeLabel: messages.pendingRequests, icon: UserCheckIcon },
        { href: adminReportsPath, label: problemReportMessages.adminTitle, badge: newReports, badgeLabel: problemReportMessages.statuses.new, icon: MessageSquareWarningIcon },
      ],
    },
    {
      label: messages.cohortStructure,
      items: [
        { href: "/admin/system/cohorts", label: messages.manageCohorts, icon: FolderKanbanIcon },
        { href: "/admin/system/students", label: messages.allStudents, icon: GraduationCapIcon },
      ],
    },
    { label: messages.crossCohortFinance, items: [{ href: "/admin/system/batches", label: messages.crossCohortCollections, icon: SplitIcon }] },
    {
      label: messages.accessAndSystem,
      items: [
        { href: "/admin/system/admins", label: messages.admin, icon: ShieldCheckIcon },
        { href: "/admin/system/settings", label: messages.systemSettings, icon: Settings2Icon },
        { href: "/admin/system/logs", label: messages.systemAuditLogs, icon: ScrollTextIcon },
      ],
    },
  ];
  const flatItems = groups.flatMap((group) => group.items);
  return { label: messages.systemMenu, groups, mobilePrimaryHref: "/admin/system/pending", flatItems };
}
