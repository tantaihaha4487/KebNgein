import { requireAdminPage } from "@/lib/auth/page-session";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import type { NavItem } from "@/components/nav/nav-links";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage();

  // The approval queue used to be its own nav item: a mostly-empty page holding a permanent
  // slot, and — worse — no way to know a request was waiting without opening it. It now
  // lives in a tab of /admin/members, and this count is what makes it visible from anywhere
  // in the admin section. The layout is already dynamic (it checks live authority), and the
  // { status, role } compound index covers this count.
  await dbConnect();
  const pendingUsers = user.isSuperAdmin
    ? await UserModel.countDocuments({ status: "pending" })
    : 0;

  const navItems: NavItem[] = [
    { href: "/admin", label: "แดชบอร์ด" },
    { href: "/admin/members", label: "สมาชิก", badge: pendingUsers, badgeLabel: "คำขอรอตรวจสอบ" },
    { href: "/admin/students", label: "รายชื่อนักศึกษา" },
    { href: "/admin/payments", label: "ตรวจสอบสลิป" },
    { href: "/admin/collections", label: "รายการเก็บเงิน" },
    { href: "/admin/balance", label: "ยอดเงินกลาง" },
    { href: "/admin/notifications", label: "การแจ้งเตือน" },
    { href: "/admin/settings", label: "ตั้งค่า" },
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein แอดมิน" user={user} navItems={navItems} mobilePrimaryHref="/admin/payments" homeHref="/admin" />
      <PageTransition>{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
